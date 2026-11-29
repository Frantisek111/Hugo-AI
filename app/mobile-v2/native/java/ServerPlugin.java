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
    @PluginMethod public void connect(PluginCall call) {
        final String origin;
        try {
            origin = ServerAddress.parse(call.getString("address"));
        } catch (IllegalArgumentException error) {
            call.reject("Zadejte adresu, kterou vám dal správce, třeba http://192.168.1.50:5173. Mimo místní síť jen HTTPS.");
            return;
        }
        bridge.execute(() -> {
            if (!HledaniCentra.odpovida(origin)) {
                call.reject("Na adrese " + origin.replaceFirst("^https?://", "") + " HUGO Centrum neodpovědělo. Zkontrolujte, že je telefon ve Wi-Fi oddělení, že na počítači s centrem je v app/.env HUGO_MOBIL=1 (a centrum po změně restartované) a že firewall pouští port 5173.");
                return;
            }
            ServerAddress.save(getContext(), origin);
            call.resolve();
            getActivity().runOnUiThread(() -> ((MainActivity) getActivity()).openCentrum());
        });
    }

    @PluginMethod public void discover(PluginCall call) {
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
