package cz.hugo.centrum;

import java.io.BufferedReader;
import java.io.IOException;
import java.util.HashMap;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

final class AlertStream {
    interface Listener { void changed(Map<String, Integer> pending); }
    private final Map<String, Integer> pending = new HashMap<>();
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
                pending.clear();
                for (int i = 0; i < alerts.length(); i++) ingest(alerts.getJSONObject(i));
            } else {
                ingest(object.getJSONObject("upozorneni"));
            }
            listener.changed(new HashMap<>(pending));
        } catch (JSONException malformed) {
            throw new IOException("Neplatná událost HUGO Centra");
        }
    }

    private void ingest(JSONObject alert) throws JSONException {
        String id = alert.getString("id");
        String level = alert.optString("uroven");
        boolean urgent = "nalehave".equals(level);
        boolean escalated = alert.optBoolean("eskalovano");
        boolean calls = alert.optBoolean("volat", urgent);
        boolean soft = !locked && alert.optBoolean("prosba") && !urgent && !escalated;
        if (calls && !soft && "nove".equals(alert.optString("stav"))) {
            pending.put(id, escalated ? 3 : urgent ? 2 : 1);
        } else {
            pending.remove(id);
        }
    }
}
