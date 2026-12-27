package cz.hugo.centrum;

import cz.hugo.centrum.WebCallState.Session;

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

    public static void main(String[] args) {
        assert WebCallState.POLL_MS == 1_800;
        WebCallStateTest test = new WebCallStateTest();
        test.markers();
        test.stalledRenderer();
        test.reordered();
        test.navigationAndResume();
        test.accountChange();
        // Node ověří přímo výraz použitý ve WebView s náhradou dokumentu.
        System.out.print(WebCallState.PROBE);
    }
}
