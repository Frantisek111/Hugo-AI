package cz.hugo.centrum;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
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
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Hlídá přivolání sestry, i když je aplikace na pozadí nebo je telefon zamčený.
 * Jedno spojení s centrem (SSE se stejnou relací jako WebView). Nic o dítěti se neukládá ani neukazuje:
 * oznámení nese jen medvídka a místnost, na zamčeném displeji jen obecnou výzvu.
 */
public final class VolaniService extends Service {
    private static final String LINK = "hugo-spojeni";
    private static final String NORMAL = "hugo-privolani";
    private static final String URGENT = "hugo-nalehave";
    private static final String PROSBA = "hugo-prosba";
    private static final int LINK_ID = 3501, CALL_ID = 3502, PROSBA_ID = 3503;
    private static final int TEAL = Color.rgb(101, 72, 199); // barva značky max
    private static final int RED = Color.rgb(184, 31, 53);
    static volatile boolean running;
    private static volatile boolean visible;
    private static VolaniService instance;
    private final AtomicBoolean stopping = new AtomicBoolean();
    private final Handler main = new Handler(Looper.getMainLooper());
    private NotificationManager notifications;
    private volatile HttpURLConnection connection;
    private Thread monitor;
    private Map<String, AlertStream.Hlaseni> previous = Collections.emptyMap();
    private Map<String, AlertStream.Hlaseni> prosby = Collections.emptyMap();
    private volatile boolean pripojeno;
    private final Runnable repeat = new Runnable() {
        @Override public void run() {
            if (visible || previous.isEmpty() || stopping.get()) return;
            vibrate(isUrgent());
            main.postDelayed(this, 12_000);
        }
    };

    static void setVisible(boolean foreground) {
        visible = foreground;
        VolaniService s = instance;
        if (s == null) return;
        s.main.removeCallbacks(s.repeat);
        if (foreground) {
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
        channel(NORMAL, "Přivolání sestry", "Medvídek volá sestru k dítěti.", RingtoneManager.TYPE_NOTIFICATION, new long[]{0, 300, 180, 300}, NotificationManager.IMPORTANCE_HIGH);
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
        if (monitor != null) return START_NOT_STICKY;
        startForeground(LINK_ID, persistent(false));
        String origin = ServerAddress.read(this);
        monitor = new Thread(() -> watch(origin), "hugo-nurse-calls");
        monitor.start();
        return START_NOT_STICKY;
    }

    private Notification persistent(boolean ok) {
        return new Notification.Builder(this, LINK).setSmallIcon(R.drawable.hugo_notification)
            .setColor(TEAL)
            .setContentTitle(ok ? "Hlídám přivolání" : "Připojuji se k centru")
            .setContentText(ok ? "Přivolání přijdou i se zamčeným telefonem." : "Přivolání přijdou, až se telefon spojí s centrem.")
            .setContentIntent(openApp(35)).setOngoing(true).setShowWhen(false).build();
    }

    private void spojeni(boolean ok) {
        if (pripojeno == ok) return;
        pripojeno = ok;
        main.post(() -> { if (!stopping.get()) notifications.notify(LINK_ID, persistent(ok)); });
    }

    private void watch(String origin) {
        int pause = 800;
        while (!stopping.get() && !Thread.currentThread().isInterrupted()) {
            String cookie = origin.isEmpty() ? "" : ServerAddress.sessionCookie(origin);
            if (cookie.isEmpty() || !origin.equals(ServerAddress.read(this))) break;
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
                    spojeni(true);
                    try (BufferedReader reader = new BufferedReader(new InputStreamReader(current.getInputStream(), StandardCharsets.UTF_8))) {
                        new AlertStream().listen(reader, (calls, requests) -> main.post(() -> publish(calls, requests)));
                    }
                }
            } catch (Exception networkChanged) {
                // Po výpadku znovu načteme autorizovaný snapshot, nikdy neukládáme údaje dítěte.
            } finally {
                HttpURLConnection current = connection;
                connection = null;
                if (current != null) current.disconnect();
            }
            spojeni(false);
            try {
                Thread.sleep(pause);
                pause = Math.min(10_000, pause * 2);
            } catch (InterruptedException finish) {
                Thread.currentThread().interrupt();
            }
        }
        if (!stopping.get()) main.post(this::stopSelf);
    }

    private PendingIntent openApp(int code) {
        Intent reopen = new Intent(this, CentrumActivity.class).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(this, code, reopen, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private void publish(Map<String, AlertStream.Hlaseni> calls, Map<String, AlertStream.Hlaseni> requests) {
        if (stopping.get()) return;
        boolean newlyUrgent = false;
        for (Map.Entry<String, AlertStream.Hlaseni> e : calls.entrySet()) {
            AlertStream.Hlaseni pred = previous.get(e.getKey());
            if (pred == null || e.getValue().uroven > pred.uroven) newlyUrgent = true;
        }
        boolean novaProsba = false;
        for (String id : requests.keySet()) if (!prosby.containsKey(id)) novaProsba = true;
        previous = calls;
        prosby = requests;

        if (calls.isEmpty() || visible) {
            notifications.cancel(CALL_ID);
            zobrazenePrivolani = "";
            main.removeCallbacks(repeat);
        }
        if (requests.isEmpty() || visible) notifications.cancel(PROSBA_ID);

        if (newlyUrgent) {
            vibrate(isUrgent());
            if (!visible) {
                notifyCall();
                main.removeCallbacks(repeat);
                main.postDelayed(repeat, 12_000);
            }
        } else if (!calls.isEmpty() && !visible && !podpis(calls).equals(zobrazenePrivolani)) {
            // jedno přivolání vyřešil někdo jiný: text se tiše obnoví, telefon znovu nezazvoní
            notifyCall(false);
        }
        if (novaProsba && !visible) notifyProsba();
    }

    private boolean isUrgent() {
        for (AlertStream.Hlaseni h : previous.values()) if (h.uroven >= 2) return true;
        return false;
    }

    private void vibrate(boolean urgent) {
        Vibrator vibrator = getSystemService(Vibrator.class);
        if (vibrator != null && vibrator.hasVibrator()) {
            vibrator.vibrate(VibrationEffect.createWaveform(urgent ? new long[]{0, 500, 200, 500} : new long[]{0, 280, 150, 280}, -1));
        }
    }

    private String zobrazenePrivolani = "";

    private static String podpis(Map<String, AlertStream.Hlaseni> m) {
        StringBuilder s = new StringBuilder();
        for (Map.Entry<String, AlertStream.Hlaseni> e : m.entrySet()) s.append(e.getKey()).append(':').append(e.getValue().uroven).append('|');
        return s.toString();
    }

    private void notifyCall() {
        notifyCall(true);
    }

    private void notifyCall(boolean zazvonit) {
        if (previous.isEmpty()) return;
        zobrazenePrivolani = podpis(previous);
        boolean urgent = isUrgent();
        AlertStream.Hlaseni prvni = previous.values().iterator().next();
        int pocet = previous.size();
        String title = (urgent ? "Naléhavé: " : "") + (pocet == 1 ? prvni.kde() + " volá sestru" : pocet + " medvídci volají sestru");
        String text = pocet == 1 ? "Klepněte a potvrďte „Jdu tam“." : "Nejdéle čeká " + prvni.kde() + ". Klepněte a potvrďte „Jdu tam“.";
        // na zamčeném displeji bez podrobností: místnost tam neuvidí nikdo cizí
        Notification verejne = new Notification.Builder(this, urgent ? URGENT : NORMAL)
            .setSmallIcon(R.drawable.hugo_notification).setColor(urgent ? RED : TEAL)
            .setContentTitle(urgent ? "Naléhavé přivolání sestry" : "Přivolání sestry")
            .setContentText("Odemkněte telefon a otevřete HUGO.").build();
        Notification.Builder b = new Notification.Builder(this, urgent ? URGENT : NORMAL)
            .setSmallIcon(R.drawable.hugo_notification).setColor(urgent ? RED : TEAL).setColorized(urgent)
            .setContentTitle(title).setContentText(text)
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
        AlertStream.Hlaseni prvni = prosby.values().iterator().next();
        int pocet = prosby.size();
        Notification verejne = new Notification.Builder(this, PROSBA).setSmallIcon(R.drawable.hugo_notification).setColor(TEAL)
            .setContentTitle("Dítě o něco prosí").setContentText("Odemkněte telefon a otevřete HUGO.").build();
        notifications.notify(PROSBA_ID, new Notification.Builder(this, PROSBA)
            .setSmallIcon(R.drawable.hugo_notification).setColor(TEAL)
            .setContentTitle(pocet == 1 ? "Dítě prosí: " + prvni.kde() : pocet + " děti o něco prosí")
            .setContentText("Klepněte a potvrďte „Vyřizuji“.")
            .setVisibility(Notification.VISIBILITY_PRIVATE).setPublicVersion(verejne)
            .setCategory(Notification.CATEGORY_MESSAGE)
            .setContentIntent(openApp(39)).setAutoCancel(true).build());
    }

    @Override public void onDestroy() {
        stopping.set(true);
        HttpURLConnection current = connection;
        if (current != null) current.disconnect();
        if (monitor != null) monitor.interrupt();
        main.removeCallbacksAndMessages(null);
        notifications.cancel(CALL_ID);
        notifications.cancel(PROSBA_ID);
        stopForeground(STOP_FOREGROUND_REMOVE);
        instance = null;
        running = false;
        super.onDestroy();
    }

    @Override public IBinder onBind(Intent intent) { return null; }
}
