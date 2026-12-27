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
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;

public final class VolaniService extends Service {
    private static final String LINK = "hugo-spojeni";
    private static final String NORMAL = "hugo-privolani";
    private static final String URGENT = "hugo-nalehave";
    private static final int LINK_ID = 3501, CALL_ID = 3502;
    static volatile boolean running;
    private static volatile boolean webReady;
    private static VolaniService instance;
    private final AtomicBoolean stopping = new AtomicBoolean();
    private final Handler main = new Handler(Looper.getMainLooper());
    private NotificationManager notifications;
    private volatile HttpURLConnection connection;
    private Thread monitor;
    private Map<String, Integer> previous = Collections.emptyMap();
    private final Runnable repeat = new Runnable() {
        @Override public void run() {
            if (webReady || previous.isEmpty() || stopping.get()) return;
            vibrate(isUrgent());
            main.postDelayed(this, 12_000);
        }
    };

    static void signOut(Context context) {
        // Při odhlášení znovu neohlašujeme přivolání předchozí relace.
        if (instance != null) instance.stopping.set(true);
        webReady = false;
        context.stopService(new Intent(context, VolaniService.class));
    }

    // Opakovaná kontrola stránky nesmí znovu zvonit ani odsunout vibraci o dalších 12 s.
    static void setWebReady(boolean ready) {
        if (webReady == ready) return;
        webReady = ready;
        if (instance == null) return;
        instance.main.removeCallbacks(instance.repeat);
        if (ready) {
            instance.notifications.cancel(CALL_ID);
        } else if (!instance.previous.isEmpty()) {
            instance.notifyCall();
            instance.main.postDelayed(instance.repeat, 12_000);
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
        if (monitor != null) return START_NOT_STICKY;
        Notification persistent = new Notification.Builder(this, LINK).setSmallIcon(R.drawable.hugo_notification)
            .setContentTitle(getString(R.string.app_name)).setContentText("Sledování přivolání na oddělení je zapnuté.")
            .setContentIntent(openApp()).setOngoing(true).setShowWhen(false).build();
        startForeground(LINK_ID, persistent);
        String origin = ServerAddress.read(this);
        if (origin.isEmpty()) {
            stopSelf();
            return START_NOT_STICKY;
        }
        monitor = new Thread(() -> watch(origin), "hugo-nurse-calls");
        monitor.start();
        return START_NOT_STICKY;
    }

    private void watch(String origin) {
        int pause = 800;
        while (!stopping.get() && !Thread.currentThread().isInterrupted()) {
            if (!origin.equals(ServerAddress.read(this))) break;
            String cookie = ServerAddress.sessionCookie(origin);
            if (cookie.isEmpty()) break;
            try {
                HttpURLConnection current = ServerAddress.request(origin, ServerAddress.EVENTS, 35_000);
                connection = current;
                current.setRequestProperty("Accept", "text/event-stream");
                current.setRequestProperty("Cookie", cookie);
                int status = current.getResponseCode();
                if (status == 401 || status == 403) break;
                String type = current.getContentType();
                if (status == 200 && type != null && type.startsWith("text/event-stream")) {
                    pause = 800;
                    try (BufferedReader reader = new BufferedReader(new InputStreamReader(current.getInputStream(), StandardCharsets.UTF_8))) {
                        new AlertStream().listen(reader, calls -> main.post(() -> publish(calls)));
                    }
                }
            } catch (Exception networkChanged) {
                // Po výpadku znovu načteme autorizovaný snapshot, nikdy neukládáme údaje dítěte.
            } finally {
                HttpURLConnection current = connection;
                connection = null;
                if (current != null) current.disconnect();
            }
            try {
                Thread.sleep(pause);
                pause = Math.min(10_000, pause * 2);
            } catch (InterruptedException finish) {
                Thread.currentThread().interrupt();
            }
        }
        if (!stopping.get()) main.post(this::stopSelf);
    }

    private PendingIntent openApp() {
        Intent reopen = new Intent(this, CentrumActivity.class).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(this, 35, reopen, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private void publish(Map<String, Integer> calls) {
        if (stopping.get()) return;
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
        stopping.set(true);
        HttpURLConnection current = connection;
        if (current != null) current.disconnect();
        if (monitor != null) monitor.interrupt();
        main.removeCallbacksAndMessages(null);
        notifications.cancel(CALL_ID);
        stopForeground(STOP_FOREGROUND_REMOVE);
        instance = null;
        webReady = false;
        running = false;
        super.onDestroy();
    }

    @Override public IBinder onBind(Intent intent) { return null; }
}
