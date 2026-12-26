package cz.hugo.centrum;

import android.content.Context;
import android.content.SharedPreferences;
import android.webkit.CookieManager;
import android.webkit.WebStorage;
import java.net.HttpURLConnection;
import java.util.List;

/** Spouští trust.mjs proti skutečné třídě ServerAddress každé edice bez síťových požadavků. */
public class ServerAddressTest {
    private static final String CENTRUM = "https://centrum.nemocnice.test";
    private static final String JINE = "https://jinde.nemocnice.test";
    private static final String MISTNI = "http://192.168.10.8:5173";

    interface Akce { void spustit() throws Exception; }
    static void odmitnout(Akce akce) throws Exception {
        try {
            akce.spustit();
            throw new AssertionError("Nepovolená adresa prošla.");
        } catch (IllegalArgumentException spravne) {
            // Zamítnout dřív, než se přistoupí ke cookie nebo k síti.
        }
    }

    public static void main(String[] args) throws Exception {
        Context context = new Context();
        SharedPreferences data = context.getSharedPreferences("hugo_mobile", 0);
        BuildConfig.HUGO_MOBIL_ORIGIN = CENTRUM;
        assert ServerAddress.parse("  https://CENTRUM.nemocnice.test:443/ ").equals(CENTRUM);
        assert ServerAddress.sameOrigin(CENTRUM, CENTRUM + "/mobile-v2/web/#/ja");
        assert ServerAddress.sameOrigin(CENTRUM, CENTRUM + ":443/api/ucet/stav?x=y");
        for (String url : List.of(JINE, MISTNI, "http://centrum.nemocnice.test", "file:///x", "about:blank",
                "https://jine@" + CENTRUM.substring(8), CENTRUM + ".jine.test", CENTRUM + ":8443",
                CENTRUM + "\\@jine.test", "//centrum.nemocnice.test", CENTRUM + ":")) {
            odmitnout(() -> ServerAddress.parse(url));
            odmitnout(() -> ServerAddress.request(url, ServerAddress.EVENTS, 20));
            odmitnout(() -> ServerAddress.sessionCookie(url));
            odmitnout(() -> ServerAddress.save(context, url));
            assert !ServerAddress.sameOrigin(CENTRUM, url);
        }
        assert CookieManager.reads == 0;
        for (String path : List.of("/a", "/../", "?", "#", "/?a=b", ":0", ":65536")) {
            odmitnout(() -> ServerAddress.parse(CENTRUM + path));
        }
        odmitnout(() -> ServerAddress.request(CENTRUM, "//jine.test", 20));
        HttpURLConnection stream = ServerAddress.request(CENTRUM, ServerAddress.EVENTS, 20);
        assert !stream.getInstanceFollowRedirects() && !stream.getUseCaches();
        assert stream.getURL().toString().equals(CENTRUM + "/api/udalosti");
        stream.disconnect();

        // Starší adresu nelze automaticky otevřít ani při shodě názvu, dokud není obnovena důvěra.
        for (String stara : List.of(MISTNI, JINE, CENTRUM, "neplatna")) {
            data.edit().putString("server", stara).apply();
            assert ServerAddress.read(context).isEmpty();
        }
        if ("mobile-v2".equals(args[0])) {
            data.edit().putString("nedavne", JINE + "\n" + MISTNI + "\n" + CENTRUM).apply();
            assert ServerAddress.class.getDeclaredMethod("nedavne", Context.class)
                .invoke(null, context).equals(List.of(CENTRUM));
        }
        ServerAddress.activate(context, CENTRUM, () -> {
            assert WebStorage.deleted && CookieManager.flushed;
            assert ServerAddress.read(context).equals(CENTRUM);
        });
        assert ServerAddress.read(context).isEmpty();
        CookieManager.finish();
        assert ServerAddress.read(context).equals(CENTRUM);
        assert ServerAddress.sessionCookie(CENTRUM).equals("hugo_relace=test");
        BuildConfig.HUGO_MOBIL_ORIGIN = CENTRUM + ":8443";
        assert ServerAddress.read(context).isEmpty();
        assert ServerAddress.parse(CENTRUM + ":8443").equals(BuildConfig.HUGO_MOBIL_ORIGIN);
        odmitnout(() -> ServerAddress.parse(CENTRUM));

        BuildConfig.HUGO_LOCAL_TEST = true;
        odmitnout(() -> ServerAddress.parse(MISTNI));
        BuildConfig.DEBUG = true;
        odmitnout(() -> ServerAddress.parse(MISTNI));
        BuildConfig.APPLICATION_ID += ".test";
        assert ServerAddress.parse(MISTNI).equals(MISTNI);
        odmitnout(() -> ServerAddress.parse("http://8.8.8.8"));
        odmitnout(() -> ServerAddress.parse("http://192.168.01.4"));
        odmitnout(() -> ServerAddress.parse(JINE));
        ServerAddress.save(context, MISTNI);
        BuildConfig.DEBUG = false;
        assert ServerAddress.read(context).isEmpty();
    }
}
