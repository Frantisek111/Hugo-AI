package cz.hugo.centrum;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;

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
            try {
                probe(origin);
                MainActivity activity = (MainActivity) getActivity();
                activity.runOnUiThread(() -> {
                    if (activity.isFinishing() || activity.isDestroyed()) return;
                    ServerAddress.activate(activity, origin, () -> {
                        if (activity.isFinishing() || activity.isDestroyed()) return;
                        call.resolve();
                        activity.openCentrum();
                    });
                });
            } catch (Exception error) {
                call.reject("Centrum na této adrese neodpovědělo. Zkontrolujte adresu a síť oddělení.");
            }
        });
    }

    private void probe(String origin) throws Exception {
        HttpURLConnection connection = ServerAddress.request(origin, ServerAddress.ACCOUNT, 6000);
        connection.setRequestProperty("Accept", "application/json");
        try {
            if (connection.getResponseCode() != 200) throw new IllegalStateException();
            String type = connection.getContentType();
            if (type == null || !type.startsWith("application/json")) throw new IllegalStateException();
            try (InputStream stream = connection.getInputStream(); ByteArrayOutputStream data = new ByteArrayOutputStream()) {
                byte[] buffer = new byte[1024];
                int size;
                while ((size = stream.read(buffer)) != -1) {
                    if (data.size() + size > 16_384) throw new IllegalStateException();
                    data.write(buffer, 0, size);
                }
                JSONObject state = new JSONObject(new String(data.toByteArray(), StandardCharsets.UTF_8));
                if (!(state.opt("prvniSpusteni") instanceof Boolean)
                    || !(state.opt("zamceno") instanceof Boolean) || !state.has("uzivatel")) throw new IllegalStateException();
            }
        } finally {
            connection.disconnect();
        }
    }
}
