package cz.hugo.centrum;

import cz.hugo.centrum.WebCallState.Session;
import java.io.BufferedReader;
import java.io.IOException;
import java.io.StringReader;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONObject;

/** Spouští trust.mjs pro každou edici. Čas posouváme bez čekání a bez telefonu. */
public final class WebCallStateTest {
    private long now = 100;
    private final WebCallState state = new WebCallState(() -> now);

    private void answer(String result) {
        assert state.accept(state.begin(), true, result);
    }

    private void markers() {
        assert !state.handlesCalls() && !state.keepAwake();
        answer("1");
        assert state.handlesCalls() && !state.keepAwake();
        answer("2");
        assert !state.handlesCalls() && state.keepAwake();
        answer("3");
        assert state.handlesCalls() && state.keepAwake();
        for (String value : new String[] {"0", null, "null", "true", "\"1\"", "", "-1", "4", "11"}) {
            answer("3");
            answer(value);
            assert !state.handlesCalls() && !state.keepAwake() && state.remaining() == 0;
        }
    }

    private void stalledRenderer() {
        long first = state.begin();
        now += 250;
        assert state.accept(first, true, "3");
        assert state.remaining() == 4_750;
        // Ani opakované pokusy bez odpovědi nesmí odsunout návrat oznámení Androidu.
        now += 1_550;
        state.begin();
        now += WebCallState.POLL_MS;
        long stalled = state.begin();
        now += 1_399;
        assert state.remaining() == 1 && state.handlesCalls();
        now++;
        assert !state.handlesCalls() && !state.keepAwake() && state.remaining() == 0;
        now += 3_600;
        state.accept(stalled, true, "3");
        assert !state.handlesCalls();
        answer("1");
        now += WebCallState.POLL_MS;
        answer("1");
        now += 4_999;
        assert state.handlesCalls();
        now++;
        assert !state.handlesCalls();
    }

    private void reordered() {
        long old = state.begin();
        long latest = state.begin();
        assert !state.accept(old, true, "1");
        assert !state.handlesCalls();
        assert state.accept(latest, true, "1");
        assert !state.accept(old, false, "0");
        assert !state.accept(latest, true, "0");
        assert state.handlesCalls();
        old = state.begin();
        answer("0");
        assert !state.accept(old, true, "3");
        assert !state.handlesCalls() && !state.keepAwake();
    }

    private void navigationAndResume() {
        answer("3");
        long oldPage = state.begin();
        state.reset();
        assert !state.handlesCalls() && !state.keepAwake();
        assert !state.accept(oldPage, true, "3");
        long beforePause = state.begin();
        state.reset();
        state.reset();
        long afterResume = state.begin();
        assert !state.accept(beforePause, true, "3");
        assert !state.handlesCalls();
        assert state.accept(afterResume, true, "1");
        assert state.handlesCalls();
        // Před odpovědí se změnila adresa, relace nebo viditelnost dokumentu.
        state.accept(state.begin(), false, "3");
        assert !state.handlesCalls() && !state.keepAwake();
    }

    private void accountChange() {
        String origin = "https://centrum.test";
        Session first = Session.select(null, origin, "one");
        assert first != null && first.matches(origin, "one");
        // Při výpadku stejné relace zůstane zachovaná i připomínka přivolání.
        Session retry = Session.select(first, origin, "one");
        assert retry == first;
        // Stejná adresa nestačí. Ani návrat ke stejnému účtu nesmí přijmout starou zprávu.
        Session second = Session.select(first, origin, "two");
        assert second != null && second != first && !second.matches(origin, "one");
        Session back = Session.select(second, origin, "one");
        assert back != null && back.matches(origin, "one") && back != first && back != second;
        Session elsewhere = Session.select(back, "https://jine.test", "one");
        assert elsewhere != null && elsewhere != back && !elsewhere.matches(origin, "one");
        assert Session.select(first, "", "one") == null;
        assert Session.select(first, origin, "") == null;
        assert Session.select(null, origin, "one") != first;

        StringBuilder delivered = new StringBuilder();
        first.deliver(retry, () -> delivered.append("retry"));
        first.deliver(second, () -> delivered.append("old call"));
        second.deliver(back, () -> delivered.append("old request"));
        first.deliver(back, () -> delivered.append("old disconnect"));
        back.deliver(elsewhere, () -> delivered.append("old server"));
        elsewhere.deliver(null, () -> delivered.append("signed out"));
        elsewhere.deliver(elsewhere, () -> delivered.append("/new"));
        assert "retry/new".contentEquals(delivered);
    }

    private int publications;
    private Map<String, Integer> calls = Map.of();
    private Map<String, Integer> requests = Map.of();

    // Obě edice spouštějí stejnou zkoušku. Druhá navíc předává mírné prosby.
    private void changed(Map<String, Integer> updates) {
        changed(updates, Map.of());
    }

    private void changed(Map<String, Integer> updates, Map<String, Integer> soft) {
        publications++;
        calls = updates;
        requests = soft;
    }

    private static JSONObject alert(String id) {
        return new JSONObject().put("id", id).put("uroven", "nalehave").put("stav", "nove").put("eskalovano", false);
    }

    private static String frame(String event, JSONObject data) {
        return "event: " + event + "\ndata: " + data.register() + "\n\n";
    }

    private static String snapshot(Object... values) {
        return frame("snapshot", new JSONObject().put("upozorneni", new JSONArray(values)));
    }

    private static String change(JSONObject value) {
        return frame("upozorneni", new JSONObject().put("akce", "zmena").put("upozorneni", value));
    }

    private void listen(String events) throws IOException {
        new AlertStream().listen(new BufferedReader(new StringReader(events)), this::changed);
    }

    private void reject(String events, int expectedPublications) {
        int before = publications;
        try {
            listen(events);
            throw new AssertionError("Vadný proud byl přijat");
        } catch (IOException expected) {
            assert publications == before + expectedPublications;
            assert calls.equals(Map.of("a", 2)) && requests.isEmpty();
        }
    }

    private void stream(boolean v2) throws IOException {
        String initial = snapshot(alert("a"));
        String ping = "event: ping\ndata: {}\n\n";
        listen(initial);
        assert publications == 1 && calls.equals(Map.of("a", 2));
        // Odmítnutý nový proud nesmí zrušit již přijaté přivolání.
        reject("", 0);
        reject(": keepalive\n\n", 0);
        reject(ping + ping + initial, 0);
        reject(change(alert("a").put("stav", "jde")) + initial, 0);
        reject("event: snapshot\ndata: {\n\n", 0);
        reject(frame("snapshot", new JSONObject()), 0);
        reject(frame("snapshot", new JSONObject().put("upozorneni", "bad")), 0);
        reject(initial + frame("upozorneni", new JSONObject().put("akce", "bad").put("upozorneni", alert("b"))), 1);
        reject(frame("snapshot", new JSONObject().put("upozorneni", new JSONArray()).put("zamceno", "false")), 0);
        reject(snapshot("bad"), 0);
        reject(snapshot(alert("a"), alert("a").put("stav", "vyreseno")), 0);
        reject(snapshot(new JSONObject().put("id", "a").put("uroven", "info").put("stav", "nove")), 0);
        for (JSONObject bad : new JSONObject[] {
            alert(" "), alert("a").put("id", 1), alert("a").put("uroven", "urgent"),
            alert("a").put("stav", "neplatny"), alert("a").put("eskalovano", 1),
            alert("a").put("volat", "false"), alert("a").put("prosba", "true")
        }) {
            reject(snapshot(bad), 0);
            reject(initial + snapshot(alert("b"), bad), 1);
            reject(initial + change(bad), 1);
        }

        int before = publications;
        listen(initial + ping + change(alert("a").put("eskalovano", true)));
        assert publications == before + 2 && calls.equals(Map.of("a", 3));
        for (String status : new String[] { "prevzato", "jde", "vyreseno" }) {
            listen(initial + change(alert("a").put("stav", status)));
            assert calls.isEmpty();
        }
        listen(snapshot() + frame("upozorneni", new JSONObject().put("akce", "nove").put("upozorneni", alert("b"))));
        assert calls.equals(Map.of("b", 2));
        JSONObject soft = alert("p").put("uroven", "dulezite").put("volat", true).put("prosba", true);
        listen(snapshot(soft, alert("i").put("uroven", "info")));
        assert calls.isEmpty() && requests.equals(v2 ? Map.of("p", 1) : Map.of());
        listen(frame("snapshot", new JSONObject().put("zamceno", true).put("upozorneni", new JSONArray(soft))));
        assert calls.equals(Map.of("p", 1)) && requests.isEmpty();
        listen(snapshot());
        assert calls.isEmpty() && requests.isEmpty();
    }

    public static void main(String[] args) throws IOException {
        assert WebCallState.POLL_MS == 1_800;
        WebCallStateTest test = new WebCallStateTest();
        test.markers();
        test.stalledRenderer();
        test.reordered();
        test.navigationAndResume();
        test.accountChange();
        test.stream("mobile-v2".equals(args[0]));
        // Node ověří přímo výraz použitý ve WebView s náhradou dokumentu.
        System.out.print(WebCallState.PROBE);
    }
}
