package cz.hugo.centrum;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.VibrationEffect;
import android.os.Vibrator;
import cz.hugo.centrum.WebCallState.Session;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.Map;
import java.util.concurrent.Executor;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicReference;

public final class VolaniService extends Service {
    private static final String LINK = "hugo-spojeni";
    private static final String NORMAL = "hugo-privolani";
    private static final String URGENT = "hugo-nalehave";
    private static final int LINK_ID = 3501, CALL_ID = 3502;
    private static final Executor CLEANUP = Executors.newSingleThreadExecutor(
        task -> new Thread(task, "hugo-nurse-calls-close"));
    static volatile boolean running;
    private static VolaniService instance;
    private boolean webReady;
    private boolean stopping;
    private final Handler main = new Handler(Looper.getMainLooper());
    private NotificationManager notifications;
    private Session session;
    private Monitor monitor;
    private int pause = 800;
    private boolean pripojeno;
    private final Runnable reconnect = () -> {
        Session current = syncSession();
        if (current != null && monitor == null) connect(current);
    };
    private Map<String, Integer> previous = Collections.emptyMap();
    private final Runnable repeat = new Runnable() {
        @Override public void run() {
            Session expected = session;
            if (expected == null || syncSession() != expected || webReady || previous.isEmpty()) return;
            vibrate(isUrgent());
            main.postDelayed(this, 12_000);
        }
    };

    static void signOut(Context context) {
        if (instance != null) instance.stopMonitoring();
        context.stopService(new Intent(context, VolaniService.class));
    }

    private void stopMonitoring() {
        stopping = true;
        clearSession();
    }

    private void clearSession() {
        session = null;
        webReady = false;
        main.removeCallbacks(reconnect);
        main.removeCallbacks(repeat);
        previous = Collections.emptyMap();
        notifications.cancel(CALL_ID);
        if (monitor != null) monitor.close();
        monitor = null;
    }

    // Jen na hlavním vlákně. Ověření předchází i opakování a doručení zpráv z fronty.
    private Session syncSession() {
        if (stopping) return null;
        String origin = ServerAddress.read(this);
        String cookie = origin.isEmpty() ? "" : ServerAddress.sessionCookie(origin);
        Session current = Session.select(session, origin, cookie);
        if (current == null) {
            stopMonitoring();
            stopSelf();
        } else if (current != session) {
            clearSession();
            spojeni(false);
            session = current;
            pause = 800;
            connect(current);
        }
        return current;
    }

    // Opakovaná kontrola stránky nesmí znovu zvonit ani odsunout vibraci o dalších 12 s.
    static void setWebReady(String origin, String cookie, boolean ready) {
        VolaniService s = instance;
        if (s == null) return;
        Session current = s.syncSession();
        if (current == null) return;
        ready = ready && current.matches(origin, cookie);
        if (s.webReady == ready) return;
        s.webReady = ready;
        s.main.removeCallbacks(s.repeat);
        if (ready) {
            s.notifications.cancel(CALL_ID);
        } else {
            if (!s.previous.isEmpty()) {
                s.notifyCall();
                s.main.postDelayed(s.repeat, 12_000);
            }
        }
    }

    @Override public void onCreate() {
        super.onCreate();
        running = true;
        instance = this;
        notifications = getSystemService(NotificationManager.class);
        notifications.createNotificationChannel(new NotificationChannel(LINK, "Spojení s oddělením", NotificationManager.IMPORTANCE_LOW));
        channel(NORMAL, "Přivolání sestry", RingtoneManager.TYPE_NOTIFICATION, new long[]{0, 300, 180, 300});
        channel(URGENT, "Naléhavé přivolání sestry", RingtoneManager.TYPE_ALARM, new long[]{0, 650, 200, 650});
    }

    private void channel(String id, String name, int tone, long[] pattern) {
        NotificationChannel channel = new NotificationChannel(id, name, NotificationManager.IMPORTANCE_HIGH);
        channel.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
        channel.setSound(RingtoneManager.getDefaultUri(tone),
            new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_EVENT).build());
        channel.enableVibration(true);
        channel.setVibrationPattern(pattern);
        notifications.createNotificationChannel(channel);
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        startForeground(LINK_ID, persistent(pripojeno));
        syncSession();
        return START_NOT_STICKY;
    }

    private Notification persistent(boolean ok) {
        return new Notification.Builder(this, LINK).setSmallIcon(R.drawable.hugo_notification)
            .setContentTitle(ok ? "Hlídám přivolání" : "Připojuji se k centru")
            .setContentText(ok ? "Telefon je připojený k Centru." : "Čekám na spojení s Centrem.")
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .setContentIntent(openApp()).setOngoing(true).setShowWhen(false).build();
    }

    private void spojeni(boolean ok) {
        if (pripojeno == ok) return;
        pripojeno = ok;
        notifications.notify(LINK_ID, persistent(ok));
    }

    private void connect(Session current) {
        monitor = new Monitor(current);
        // Centrum posílá snímek ihned. Ani průběžná data nesmí prodloužit čekání za první ping.
        main.postDelayed(monitor.initialTimeout, 15_000);
        monitor.start();
    }

    private static void disconnect(HttpURLConnection current) {
        if (current == null) return;
        try {
            current.disconnect();
        } catch (RuntimeException ignored) {
            // Chyba při uzavření starého spojení nesmí zastavit hlídání.
        }
    }

    // Každý pokus vlastní jen své spojení. Zprávy předchozího účtu se ve frontě zahodí.
    private final class Monitor extends Thread {
        private final Session source;
        private final AtomicReference<HttpURLConnection> connection = new AtomicReference<>();
        private final Runnable initialTimeout = this::close;
        private volatile boolean closed;

        Monitor(Session source) {
            super("hugo-nurse-calls");
            this.source = source;
        }

        private void postUpdate(Runnable update) {
            main.post(() -> source.deliver(syncSession(), update));
        }

        void close() {
            main.removeCallbacks(initialTimeout);
            closed = true;
            interrupt();
            // Spojení převezme buď úklidové vlákno, nebo samotný Monitor ve finally.
            HttpURLConnection current = connection.getAndSet(null);
            if (current != null) CLEANUP.execute(() -> disconnect(current));
        }

        @Override public void run() {
            int status = 0;
            try {
                String origin = source.origin;
                if (closed || isInterrupted() || !origin.equals(ServerAddress.read(VolaniService.this))
                    || !source.matches(origin, ServerAddress.sessionCookie(origin))) return;
                HttpURLConnection current = ServerAddress.request(origin, ServerAddress.EVENTS, 35_000);
                connection.set(current);
                if (closed || isInterrupted()) return;
                current.setRequestProperty("Accept", "text/event-stream");
                current.setRequestProperty("Cookie", source.cookie);
                status = current.getResponseCode();
                String type = current.getContentType();
                if (status == 200 && type != null && type.startsWith("text/event-stream")) {
                    try (BufferedReader reader = new BufferedReader(new InputStreamReader(current.getInputStream(), StandardCharsets.UTF_8))) {
                        new AlertStream().listen(reader, calls -> postUpdate(() -> publish(calls)));
                    }
                }
            } catch (Exception networkChanged) {
                // Při výpadku stejné relace zachováme připomínky do nového snímku.
            } finally {
                boolean denied = status == 401 || status == 403;
                postUpdate(() -> {
                    main.removeCallbacks(initialTimeout);
                    monitor = null;
                    spojeni(false);
                    if (denied) {
                        stopMonitoring();
                        stopSelf();
                        return;
                    }
                    main.postDelayed(reconnect, pause);
                    pause = Math.min(10_000, pause * 2);
                });
                disconnect(connection.getAndSet(null));
            }
        }
    }

    private PendingIntent openApp() {
        Intent reopen = new Intent(this, CentrumActivity.class).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(this, 35, reopen, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private void publish(Map<String, Integer> calls) {
        if (monitor == null || monitor.closed) return;
        // První zpráva od AlertStream je vždy celý ověřený snímek.
        if (!pripojeno) {
            main.removeCallbacks(monitor.initialTimeout);
            pause = 800;
            spojeni(true);
        }
        boolean newlyUrgent = calls.entrySet().stream().anyMatch(entry ->
            entry.getValue() > previous.getOrDefault(entry.getKey(), 0));
        previous = calls;
        if (calls.isEmpty() || webReady) {
            notifications.cancel(CALL_ID);
            main.removeCallbacks(repeat);
        }
        if (!newlyUrgent) return;
        vibrate(isUrgent());
        if (!webReady) {
            notifyCall();
            main.removeCallbacks(repeat);
            main.postDelayed(repeat, 12_000);
        }
    }

    private boolean isUrgent() {
        return previous.values().stream().anyMatch(level -> level >= 2);
    }

    private void vibrate(boolean urgent) {
        Vibrator vibrator = getSystemService(Vibrator.class);
        if (vibrator != null && vibrator.hasVibrator()) {
            vibrator.vibrate(VibrationEffect.createWaveform(urgent ? new long[]{0, 500, 200, 500} : new long[]{0, 280, 150, 280}, -1));
        }
    }

    private void notifyCall() {
        boolean urgent = isUrgent();
        String title = urgent ? "Naléhavé přivolání sestry" : "Přivolání sestry";
        notifications.notify(CALL_ID, new Notification.Builder(this, urgent ? URGENT : NORMAL)
            .setSmallIcon(R.drawable.hugo_notification).setContentTitle(title)
            .setContentText("Otevřete Hugo AI a potvrďte přivolání.")
            .setVisibility(Notification.VISIBILITY_PRIVATE).setCategory(Notification.CATEGORY_ALARM)
            .setContentIntent(openApp()).setOngoing(true).setAutoCancel(false).build());
    }

    @Override public void onDestroy() {
        stopMonitoring();
        main.removeCallbacksAndMessages(null);
        stopForeground(STOP_FOREGROUND_REMOVE);
        instance = null;
        running = false;
        super.onDestroy();
    }

    @Override public IBinder onBind(Intent intent) { return null; }
}
