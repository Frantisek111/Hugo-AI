package cz.hugo.centrum;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.List;

/** Úvodní obrazovka: najít centrum v síti, nedávné adresy a ověření zadané adresy. */
@CapacitorPlugin(name = "HugoServer")
public final class ServerPlugin extends Plugin {
    @PluginMethod public void configuration(PluginCall call) {
        JSObject config = new JSObject();
        config.put("origin", BuildConfig.HUGO_MOBIL_ORIGIN);
        config.put("localTest", ServerAddress.localTest());
        call.resolve(config);
    }

    @PluginMethod public void connect(PluginCall call) {
        final String origin;
        try {
            origin = ServerAddress.parse(call.getString("address"));
        } catch (IllegalArgumentException error) {
            call.reject("Použijte adresu Centra schválenou správcem.");
            return;
        }
        bridge.execute(() -> {
            if (!HledaniCentra.odpovida(origin)) {
                call.reject("Centrum neodpovídá. Zkontrolujte připojení k síti oddělení.");
                return;
            }
            MainActivity activity = (MainActivity) getActivity();
            activity.runOnUiThread(() -> {
                if (activity.isFinishing() || activity.isDestroyed()) return;
                ServerAddress.activate(activity, origin, () -> {
                    if (activity.isFinishing() || activity.isDestroyed()) return;
                    call.resolve();
                    activity.openCentrum();
                });
            });
        });
    }

    @PluginMethod public void discover(PluginCall call) {
        if (!ServerAddress.localTest()) {
            call.reject("Hledání v síti je dostupné jen v testovací aplikaci.");
            return;
        }
        bridge.execute(() -> {
            HledaniCentra.Vysledek nalezene = HledaniCentra.najit(2500);
            JSObject vysledek = new JSObject();
            vysledek.put("adresy", pole(nalezene.pripravena));
            vysledek.put("bezMobilu", pole(nalezene.bezMobilu));
            call.resolve(vysledek);
        });
    }

    @PluginMethod public void recent(PluginCall call) {
        JSObject vysledek = new JSObject();
        vysledek.put("adresy", pole(ServerAddress.nedavne(getContext())));
        call.resolve(vysledek);
    }

    private static JSArray pole(List<String> l) {
        JSArray a = new JSArray();
        for (String s : l) a.put(s);
        return a;
    }
}
