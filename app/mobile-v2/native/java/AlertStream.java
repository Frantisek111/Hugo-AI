package cz.hugo.centrum;

import java.io.BufferedReader;
import java.io.IOException;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Čte živý proud /api/udalosti (SSE) a drží, co má telefon na pozadí ohlásit:
 *   přivolání (volat, stav nove; úroveň 1 běžné, 2 naléhavé, 3 eskalované) a měkké prosby dětí (deka, pití).
 * Ukládá jen číslo úrovně pro každé ID. Názvy zařízení ani místností do oznámení nepatří.
 */
final class AlertStream {
    interface Listener { void changed(Map<String, Integer> privolani, Map<String, Integer> prosby); }

    private final Map<String, Integer> privolani = new LinkedHashMap<>();
    private final Map<String, Integer> prosby = new LinkedHashMap<>();
    private boolean locked;

    void listen(BufferedReader reader, Listener listener) throws IOException {
        boolean initialized = false;
        String event = "";
        StringBuilder data = new StringBuilder();
        String line;
        while ((line = reader.readLine()) != null) {
            if (line.isEmpty()) {
                if (event.isEmpty() && data.length() == 0) continue;
                if (!initialized && !"snapshot".equals(event)) throw new IOException("Chybí úvodní snímek");
                accept(event, data.toString(), listener);
                initialized = true;
                event = "";
                data.setLength(0);
            } else if (line.startsWith("event:")) {
                event = line.substring(6).trim();
            } else if (line.startsWith("data:")) {
                if (data.length() + line.length() > 2_000_000) throw new IOException("Příliš velká událost");
                data.append(line.substring(5)).append('\n');
            }
        }
        if (!initialized) throw new IOException("Chybí úvodní snímek");
    }

    private void accept(String event, String data, Listener listener) throws IOException {
        if (!("snapshot".equals(event) || "upozorneni".equals(event))) return;
        try {
            JSONObject object = new JSONObject(data);
            if ("snapshot".equals(event)) {
                JSONArray alerts = object.getJSONArray("upozorneni");
                locked = flag(object, "zamceno", false);
                Set<String> seen = new HashSet<>();
                privolani.clear();
                prosby.clear();
                for (int i = 0; i < alerts.length(); i++) {
                    JSONObject alert = alerts.getJSONObject(i);
                    String id = alertId(alert);
                    if (!seen.add(id)) throw new IOException("Duplicitní upozornění");
                    ingest(id, alert);
                }
            } else {
                Object action = object.opt("akce");
                if (!"nove".equals(action) && !"zmena".equals(action)) throw new IOException("Neplatná změna");
                JSONObject alert = object.getJSONObject("upozorneni");
                ingest(alertId(alert), alert);
            }
            // Až po kontrole všech položek. Kopie chrání poslední úplný snímek i při další chybě.
            listener.changed(new LinkedHashMap<>(privolani), new LinkedHashMap<>(prosby));
        } catch (JSONException malformed) {
            throw new IOException("Neplatná událost HUGO");
        }
    }

    private static String alertId(JSONObject alert) throws IOException {
        Object id = alert.opt("id");
        if (!(id instanceof String) || ((String) id).trim().isEmpty()) throw new IOException("Chybí ID upozornění");
        return (String) id;
    }

    // Android u optBoolean převádí i text. Při vadných datech nesmíme zrušit čekající přivolání.
    private static boolean flag(JSONObject object, String key, Boolean fallback) throws IOException {
        if (fallback != null && !object.has(key)) return fallback;
        Object value = object.opt(key);
        if (!(value instanceof Boolean)) throw new IOException("Neplatný příznak upozornění");
        return (Boolean) value;
    }

    private void ingest(String id, JSONObject alert) throws IOException {
        Object level = alert.opt("uroven");
        boolean urgent = "nalehave".equals(level);
        if (!urgent && !"info".equals(level) && !"dulezite".equals(level)) {
            throw new IOException("Neplatná úroveň upozornění");
        }
        Object status = alert.opt("stav");
        boolean ceka = "nove".equals(status);
        if (!ceka && !"jde".equals(status) && !"prevzato".equals(status) && !"vyreseno".equals(status)) {
            throw new IOException("Neplatný stav upozornění");
        }
        boolean escalated = flag(alert, "eskalovano", null);
        boolean calls = flag(alert, "volat", urgent);
        boolean prosba = flag(alert, "prosba", false);
        // měkká prosba = stejné pravidlo jako v aplikaci (privolani.ts: jeMekkaProsba); na zamčené relaci je to přivolání
        boolean soft = !locked && prosba && !urgent && !escalated;
        int uroven = escalated ? 3 : urgent ? 2 : 1;
        privolani.remove(id);
        prosby.remove(id);
        if (!ceka) return;
        if (soft) prosby.put(id, uroven);
        else if (calls) privolani.put(id, uroven);
    }
}
