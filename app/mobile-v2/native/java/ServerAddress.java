package cz.hugo.centrum;

import android.content.Context;
import android.webkit.CookieManager;
import android.webkit.WebStorage;
import java.io.IOException;
import java.net.HttpURLConnection;
import java.net.URI;

final class ServerAddress {
    private static final String PREFS = "hugo_mobile";
    private static final String KEY = "server";
    private static final String KEY_NEDAVNE = "nedavne";
    private static final String TRUSTED = "overena_adresa_v1";
    private static final String COOKIE_NAME = "hugo_relace=";
    static final String ACCOUNT = "/api/ucet/stav";
    static final String EVENTS = "/api/udalosti";

    private ServerAddress() {}

    static boolean localTest() {
        return BuildConfig.DEBUG && BuildConfig.HUGO_LOCAL_TEST && BuildConfig.APPLICATION_ID.endsWith(".test");
    }

    /** Starší instalace mohla sdílet cookie mezi HTTP a HTTPS či mezi různými porty. */
    static String read(Context context) {
        android.content.SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        try {
            String saved = prefs.getString(KEY, "");
            if (saved.isEmpty()) return "";
            String origin = parse(saved);
            if (origin.equals(prefs.getString(TRUSTED, ""))) return origin;
        } catch (IllegalArgumentException | ClassCastException invalid) {
            // Po změně nemocnice nebo upgradu je nutné nové připojení.
        }
        prefs.edit().remove(KEY).remove(TRUSTED).apply();
        return "";
    }

    /** Až po smazání staré relace smí WebView otevřít nově ověřenou adresu. */
    static void activate(Context context, String input, Runnable open) {
        String origin = parse(input);
        WebStorage.getInstance().deleteAllData();
        CookieManager cookies = CookieManager.getInstance();
        cookies.removeAllCookies(removed -> {
            cookies.flush();
            save(context, origin);
            open.run();
        });
    }

    static void save(Context context, String input) {
        String origin = input.isEmpty() ? "" : parse(input);
        android.content.SharedPreferences.Editor e = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY, origin).putString(TRUSTED, origin);
        if (!origin.isEmpty()) {
            // Nejvýše tři nedávné adresy pro testovací připojení.
            java.util.List<String> l = new java.util.ArrayList<>(nedavne(context));
            l.remove(origin);
            l.add(0, origin);
            e.putString(KEY_NEDAVNE, String.join("\n", l.subList(0, Math.min(3, l.size()))));
        }
        e.apply();
    }

    static java.util.List<String> nedavne(Context context) {
        String s;
        try {
            s = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_NEDAVNE, "");
        } catch (ClassCastException invalid) {
            return java.util.Collections.emptyList();
        }
        java.util.List<String> l = new java.util.ArrayList<>();
        for (String r : s.split("\n")) {
            try {
                String origin = parse(r);
                if (!l.contains(origin)) l.add(origin);
            } catch (IllegalArgumentException invalid) {
                // Ignorovat adresy dřívější instalace.
            }
        }
        return l;
    }

    static String parse(String input) {
        String value = input == null ? "" : input.trim();
        if (!value.matches("(?i)https?://[a-z0-9.-]+(?::[1-9][0-9]{0,4})?/?")) {
            throw new IllegalArgumentException("Neplatná adresa Centra.");
        }
        URI uri = URI.create(value);
        String host = uri.getHost();
        int port = uri.getPort();
        if (host == null || port > 65535) throw new IllegalArgumentException("Neplatný název nebo port Centra.");
        boolean secure = "https".equalsIgnoreCase(uri.getScheme());
        boolean standard = port == -1 || port == (secure ? 443 : 80);
        String origin = (secure ? "https://" : "http://") + host.toLowerCase(java.util.Locale.ROOT) + (standard ? "" : ":" + port);
        if (secure && origin.equals(BuildConfig.HUGO_MOBIL_ORIGIN)) return origin;
        if (!secure && localTest() && privateAddress(host)) return origin;
        throw new IllegalArgumentException("Tato adresa není pro tuto instalaci povolená.");
    }

    private static boolean privateAddress(String host) {
        String[] segments = host.split("\\.");
        if (segments.length != 4) return false;
        int[] ip = new int[4];
        for (int i = 0; i < ip.length; i++) {
            if (!segments[i].matches("0|[1-9][0-9]{0,2}")) return false;
            ip[i] = Integer.parseInt(segments[i]);
            if (ip[i] > 255) return false;
        }
        return ip[0] == 10 || ip[0] == 127 || (ip[0] == 172 && ip[1] >= 16 && ip[1] <= 31)
            || (ip[0] == 192 && ip[1] == 168);
    }

    static boolean sameOrigin(String origin, String url) {
        try {
            if (url == null || origin == null || url.indexOf('\\') >= 0) return false;
            URI candidate = URI.create(url);
            String authority = candidate.getRawAuthority();
            return authority != null && origin.equals(parse(candidate.getScheme() + "://" + authority));
        } catch (IllegalArgumentException error) {
            return false;
        }
    }

    static HttpURLConnection request(String origin, String path, int readTimeout) throws IOException {
        if (!ACCOUNT.equals(path) && !EVENTS.equals(path) && !"/mobile-v2/web/".equals(path)) {
            throw new IllegalArgumentException("Neznámá cesta Centra.");
        }
        HttpURLConnection connection = (HttpURLConnection) URI.create(parse(origin) + path).toURL().openConnection();
        connection.setInstanceFollowRedirects(false);
        connection.setConnectTimeout(6000);
        connection.setReadTimeout(readTimeout);
        connection.setRequestProperty("Cache-Control", "no-store");
        connection.setUseCaches(false);
        return connection;
    }

    static String sessionCookie(String origin) {
        String cookies = CookieManager.getInstance().getCookie(parse(origin) + ACCOUNT);
        if (cookies != null) {
            for (String part : cookies.split(";")) {
                String cookie = part.trim();
                if (cookie.startsWith(COOKIE_NAME) && cookie.length() > COOKIE_NAME.length()) return cookie;
            }
        }
        return "";
    }
}
