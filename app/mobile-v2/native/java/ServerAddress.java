package cz.hugo.centrum;

import android.content.Context;
import android.webkit.CookieManager;
import java.io.IOException;
import java.net.HttpURLConnection;
import java.net.URI;

final class ServerAddress {
    private static final String PREFS = "hugo_mobile";
    private static final String KEY = "server";
    private static final String KEY_NEDAVNE = "nedavne";
    private static final String COOKIE_NAME = "hugo_relace=";
    static final String ACCOUNT = "/api/ucet/stav";
    static final String EVENTS = "/api/udalosti";

    private ServerAddress() {}

    static String read(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, "");
    }

    static void save(Context context, String origin) {
        android.content.SharedPreferences.Editor e = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY, origin);
        if (!origin.isEmpty()) {
            // nedávná centra (nejvýš 3): po „Změnit centrum“ se lze vrátit jedním klepnutím
            java.util.List<String> l = new java.util.ArrayList<>(nedavne(context));
            l.remove(origin);
            l.add(0, origin);
            e.putString(KEY_NEDAVNE, String.join("\n", l.subList(0, Math.min(3, l.size()))));
        }
        e.apply();
    }

    static java.util.List<String> nedavne(Context context) {
        String s = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_NEDAVNE, "");
        java.util.List<String> l = new java.util.ArrayList<>();
        for (String r : s.split("\n")) if (!r.trim().isEmpty()) l.add(r.trim());
        return l;
    }

    static String parse(String input) {
        URI uri = URI.create(input == null ? "" : input.trim());
        String scheme = uri.getScheme();
        String host = uri.getHost();
        int port = uri.getPort();
        if (host == null || uri.getRawUserInfo() != null || uri.getRawQuery() != null
                || uri.getRawFragment() != null || (!uri.getPath().isEmpty() && !"/".equals(uri.getPath()))
                || port == 0 || port > 65535
                || !("https".equalsIgnoreCase(scheme)
                    || ("http".equalsIgnoreCase(scheme) && privateAddress(host)))) {
            throw new IllegalArgumentException("Zadejte adresu HTTPS nebo místní adresu IPv4 oddělení.");
        }
        String lower = scheme.toLowerCase(java.util.Locale.ROOT);
        boolean defaultPort = port == -1 || ("https".equals(lower) && port == 443) || ("http".equals(lower) && port == 80);
        return lower + "://" + host.toLowerCase(java.util.Locale.ROOT) + (defaultPort ? "" : ":" + port);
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
            URI candidate = URI.create(url);
            String authority = candidate.getRawAuthority();
            return authority != null && origin.equals(parse(candidate.getScheme() + "://" + authority));
        } catch (IllegalArgumentException error) {
            return false;
        }
    }

    static HttpURLConnection request(String origin, String path, int readTimeout) throws IOException {
        HttpURLConnection connection = (HttpURLConnection) URI.create(origin + path).toURL().openConnection();
        connection.setInstanceFollowRedirects(false);
        connection.setConnectTimeout(6000);
        connection.setReadTimeout(readTimeout);
        connection.setRequestProperty("Cache-Control", "no-store");
        connection.setUseCaches(false);
        return connection;
    }

    static String sessionCookie(String origin) {
        String cookies = CookieManager.getInstance().getCookie(origin + ACCOUNT);
        if (cookies != null) {
            for (String part : cookies.split(";")) {
                String cookie = part.trim();
                if (cookie.startsWith(COOKIE_NAME) && cookie.length() > COOKIE_NAME.length()) return cookie;
            }
        }
        return "";
    }
}
