package cz.hugo.centrum;

import java.io.BufferedReader;
import java.io.IOException;
import java.util.LinkedHashMap;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Čte živý proud /api/udalosti (SSE) a drží, co má telefon na pozadí ohlásit:
 *   přivolání (volat, stav nove; úroveň 1 běžné, 2 naléhavé, 3 eskalované) a měkké prosby dětí (deka, pití).
 * Do oznámení jde jen medvídek a místnost, nikdy slova ani jméno dítěte (může se ukázat na zamčeném displeji).
 */
final class AlertStream {
    static final class Hlaseni {
        final int uroven;
        final boolean prosba;
        final String medvidek;
        final String mistnost;

        Hlaseni(int uroven, boolean prosba, String medvidek, String mistnost) {
            this.uroven = uroven;
            this.prosba = prosba;
            this.medvidek = medvidek;
            this.mistnost = mistnost;
        }

        String kde() {
            String nazev = medvidek.replaceFirst("(?i)^medv[ií]dek\\s+", "");
            return mistnost.isEmpty() ? nazev : nazev + ", " + mistnost;
        }
    }

    interface Listener { void changed(Map<String, Hlaseni> privolani, Map<String, Hlaseni> prosby); }

    private final Map<String, Hlaseni> privolani = new LinkedHashMap<>();
    private final Map<String, Hlaseni> prosby = new LinkedHashMap<>();
    private boolean locked;

    void listen(BufferedReader reader, Listener listener) throws IOException {
        String event = "";
        StringBuilder data = new StringBuilder();
        String line;
        while ((line = reader.readLine()) != null) {
            if (line.isEmpty()) {
                accept(event, data.toString(), listener);
                event = "";
                data.setLength(0);
            } else if (line.startsWith("event:")) {
                event = line.substring(6).trim();
            } else if (line.startsWith("data:")) {
                if (data.length() + line.length() > 2_000_000) throw new IOException("Příliš velká událost");
                data.append(line.substring(5)).append('\n');
            }
        }
    }

    private void accept(String event, String data, Listener listener) throws IOException {
        if (!("snapshot".equals(event) || "upozorneni".equals(event))) return;
        try {
            JSONObject object = new JSONObject(data);
            if ("snapshot".equals(event)) {
                JSONArray alerts = object.getJSONArray("upozorneni");
                locked = object.optBoolean("zamceno");
                privolani.clear();
                prosby.clear();
                for (int i = 0; i < alerts.length(); i++) ingest(alerts.getJSONObject(i));
            } else {
                ingest(object.getJSONObject("upozorneni"));
            }
            listener.changed(new LinkedHashMap<>(privolani), new LinkedHashMap<>(prosby));
        } catch (JSONException malformed) {
            throw new IOException("Neplatná událost HUGO");
        }
    }

    private void ingest(JSONObject alert) throws JSONException {
        String id = alert.getString("id");
        String level = alert.optString("uroven");
        boolean urgent = "nalehave".equals(level);
        boolean escalated = alert.optBoolean("eskalovano");
        boolean calls = alert.optBoolean("volat", urgent);
        boolean prosba = alert.optBoolean("prosba");
        // měkká prosba = stejné pravidlo jako v aplikaci (privolani.ts: jeMekkaProsba); na zamčené relaci je to přivolání
        boolean soft = !locked && prosba && !urgent && !escalated;
        boolean ceka = "nove".equals(alert.optString("stav"));
        Hlaseni h = new Hlaseni(escalated ? 3 : urgent ? 2 : 1, prosba, alert.optString("nazev_zarizeni", "Medvídek"), alert.optString("umisteni", ""));
        privolani.remove(id);
        prosby.remove(id);
        if (!ceka) return;
        if (soft) prosby.put(id, h);
        else if (calls) privolani.put(id, h);
    }
}
