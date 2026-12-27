package cz.hugo.centrum;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.os.Build;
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

/**
 * Hlídá přivolání sestry, i když je aplikace na pozadí nebo je telefon zamčený.
 * Jedno spojení s centrem (SSE se stejnou relací jako WebView). Nic o dítěti se neukládá ani neukazuje:
 * oznámení obsahuje jen pevnou výzvu i na odemčeném telefonu.
 */
public final class VolaniService extends Service {
    private static final String LINK = "hugo-spojeni";
    private static final String NORMAL = "hugo-privolani";
    private static final String URGENT = "hugo-nalehave";
    private static final String PROSBA = "hugo-prosba";
    private static final int LINK_ID = 3501, CALL_ID = 3502, PROSBA_ID = 3503;
    private static final int TEAL = Color.rgb(101, 72, 199); // barva značky max
    private static final int RED = Color.rgb(184, 31, 53);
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
    private Map<String, Integer> prosby = Collections.emptyMap();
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
        prosby = Collections.emptyMap();
        zobrazenePrivolani = "";
        notifications.cancel(PROSBA_ID);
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
            s.notifications.cancel(PROSBA_ID);
        } else {
            if (!s.previous.isEmpty()) {
                s.notifyCall();
                s.main.postDelayed(s.repeat, 12_000);
            }
            if (!s.prosby.isEmpty()) s.notifyProsba();
        }
    }

    @Override public void onCreate() {
        super.onCreate();
        running = true;
        instance = this;
        notifications = getSystemService(NotificationManager.class);
        NotificationChannel link = new NotificationChannel(LINK, "Spojení s oddělením", NotificationManager.IMPORTANCE_MIN);
        link.setDescription("Trvalé oznámení, že telefon hlídá přivolání.");
        link.setShowBadge(false);
        notifications.createNotificationChannel(link);
        channel(NORMAL, "Přivolání sestry", "Nové přivolání čeká na potvrzení.", RingtoneManager.TYPE_NOTIFICATION, new long[]{0, 300, 180, 300}, NotificationManager.IMPORTANCE_HIGH);
        channel(URGENT, "Naléhavé přivolání sestry", "Naléhavé nebo dlouho nevyřízené přivolání. Zvoní jako budík.", RingtoneManager.TYPE_ALARM, new long[]{0, 650, 200, 650}, NotificationManager.IMPORTANCE_HIGH);
        channel(PROSBA, "Prosba dítěte", "Dítě o něco prosí (deka, pití, maminka). Bez poplachu.", RingtoneManager.TYPE_NOTIFICATION, new long[]{0, 120}, NotificationManager.IMPORTANCE_DEFAULT);
    }

    private void channel(String id, String name, String popis, int tone, long[] pattern, int importance) {
        NotificationChannel channel = new NotificationChannel(id, name, importance);
        channel.setDescription(popis);
        channel.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
        channel.setSound(RingtoneManager.getDefaultUri(tone),
            new AudioAttributes.Builder().setUsage(tone == RingtoneManager.TYPE_ALARM ? AudioAttributes.USAGE_ALARM : AudioAttributes.USAGE_NOTIFICATION_EVENT).build());
        channel.enableVibration(true);
        channel.setVibrationPattern(pattern);
        channel.enableLights(true);
        channel.setLightColor(id.equals(URGENT) ? RED : TEAL);
        if (id.equals(URGENT) || id.equals(NORMAL)) channel.setBypassDnd(true);
        notifications.createNotificationChannel(channel);
    }

    /** Stav oznámení pro obrazovku Já: vypnutá aplikace nebo vypnutý kanál přivolání. */
    static String stavOznameni(android.content.Context context) {
        NotificationManager nm = context.getSystemService(NotificationManager.class);
        if (nm == null || !nm.areNotificationsEnabled()) return "zakazano";
        for (String id : new String[]{NORMAL, URGENT}) {
            NotificationChannel ch = nm.getNotificationChannel(id);
            if (ch != null && ch.getImportance() == NotificationManager.IMPORTANCE_NONE) return "kanal-vypnut";
        }
        return "povoleno";
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        startForeground(LINK_ID, persistent(pripojeno));
        syncSession();
        return START_NOT_STICKY;
    }

    private Notification persistent(boolean ok) {
        return new Notification.Builder(this, LINK).setSmallIcon(R.drawable.hugo_notification)
            .setColor(TEAL)
            .setContentTitle(ok ? "Hlídám přivolání" : "Připojuji se k centru")
            .setContentText(ok ? "Telefon je připojený k Centru." : "Čekám na spojení s Centrem.")
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .setContentIntent(openApp(35)).setOngoing(true).setShowWhen(false).build();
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
                        new AlertStream().listen(reader, (calls, requests) -> postUpdate(() -> publish(calls, requests)));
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

    private PendingIntent openApp(int code) {
        Intent reopen = new Intent(this, CentrumActivity.class).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(this, code, reopen, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private void publish(Map<String, Integer> calls, Map<String, Integer> requests) {
        if (monitor == null || monitor.closed) return;
        // První zpráva od AlertStream je vždy celý ověřený snímek.
        if (!pripojeno) {
            main.removeCallbacks(monitor.initialTimeout);
            pause = 800;
            spojeni(true);
        }
        boolean newlyUrgent = false;
        for (Map.Entry<String, Integer> e : calls.entrySet()) {
            Integer pred = previous.get(e.getKey());
            if (pred == null || e.getValue() > pred) newlyUrgent = true;
        }
        boolean novaProsba = false;
        for (String id : requests.keySet()) if (!prosby.containsKey(id)) novaProsba = true;
        previous = calls;
        prosby = requests;

        if (calls.isEmpty() || webReady) {
            notifications.cancel(CALL_ID);
            zobrazenePrivolani = "";
            main.removeCallbacks(repeat);
        }
        if (requests.isEmpty() || webReady) notifications.cancel(PROSBA_ID);

        if (newlyUrgent) {
            vibrate(isUrgent());
            if (!webReady) {
                notifyCall();
                main.removeCallbacks(repeat);
                main.postDelayed(repeat, 12_000);
            }
        } else if (!calls.isEmpty() && !webReady && !podpis(calls).equals(zobrazenePrivolani)) {
            // jedno přivolání vyřešil někdo jiný: text se tiše obnoví, telefon znovu nezazvoní
            notifyCall(false);
        }
        if (novaProsba && !webReady) notifyProsba();
    }

    private boolean isUrgent() {
        for (Integer h : previous.values()) if (h >= 2) return true;
        return false;
    }

    private void vibrate(boolean urgent) {
        Vibrator vibrator = getSystemService(Vibrator.class);
        if (vibrator != null && vibrator.hasVibrator()) {
            vibrator.vibrate(VibrationEffect.createWaveform(urgent ? new long[]{0, 500, 200, 500} : new long[]{0, 280, 150, 280}, -1));
        }
    }

    private String zobrazenePrivolani = "";

    private static String podpis(Map<String, Integer> m) {
        StringBuilder s = new StringBuilder();
        for (Map.Entry<String, Integer> e : m.entrySet()) s.append(e.getKey()).append(':').append(e.getValue()).append('|');
        return s.toString();
    }

    private void notifyCall() {
        notifyCall(true);
    }

    private void notifyCall(boolean zazvonit) {
        if (previous.isEmpty()) return;
        zobrazenePrivolani = podpis(previous);
        boolean urgent = isUrgent();
        String title = urgent ? "Naléhavé přivolání sestry" : "Přivolání sestry";
        Notification verejne = new Notification.Builder(this, urgent ? URGENT : NORMAL)
            .setSmallIcon(R.drawable.hugo_notification).setColor(urgent ? RED : TEAL)
            .setContentTitle(title)
            .setContentText("Odemkněte telefon a otevřete HUGO.").build();
        Notification.Builder b = new Notification.Builder(this, urgent ? URGENT : NORMAL)
            .setSmallIcon(R.drawable.hugo_notification).setColor(urgent ? RED : TEAL).setColorized(urgent)
            .setContentTitle(title).setContentText("Otevřete HUGO a potvrďte přivolání.")
            .setVisibility(Notification.VISIBILITY_PRIVATE).setPublicVersion(verejne)
            .setCategory(Notification.CATEGORY_ALARM)
            .setContentIntent(openApp(36))
            .addAction(new Notification.Action.Builder(null, "Otevřít", openApp(37)).build())
            .setOngoing(true).setAutoCancel(false).setOnlyAlertOnce(!zazvonit);
        // naléhavé přivolání rozsvítí displej přes celou obrazovku (Android 14+ jen s povolením „celoobrazovková oznámení“)
        if (urgent && (Build.VERSION.SDK_INT < 34 || notifications.canUseFullScreenIntent())) b.setFullScreenIntent(openApp(38), true);
        notifications.notify(CALL_ID, b.build());
    }

    private void notifyProsba() {
        if (prosby.isEmpty()) return;
        Notification verejne = new Notification.Builder(this, PROSBA).setSmallIcon(R.drawable.hugo_notification).setColor(TEAL)
            .setContentTitle("Dítě o něco prosí").setContentText("Odemkněte telefon a otevřete HUGO.").build();
        notifications.notify(PROSBA_ID, new Notification.Builder(this, PROSBA)
            .setSmallIcon(R.drawable.hugo_notification).setColor(TEAL)
            .setContentTitle("Prosba dítěte")
            .setContentText("Otevřete HUGO a zkontrolujte prosbu.")
            .setVisibility(Notification.VISIBILITY_PRIVATE).setPublicVersion(verejne)
            .setCategory(Notification.CATEGORY_MESSAGE)
            .setContentIntent(openApp(39)).setAutoCancel(true).build());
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
