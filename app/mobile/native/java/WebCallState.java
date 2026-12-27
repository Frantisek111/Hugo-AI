package cz.hugo.centrum;

import java.util.function.LongSupplier;

/** Pouze na hlavním vlákně. Odpověď WebView nesmí přežít stránku ani další dotaz. */
final class WebCallState {
    static final long POLL_MS = 1_800;
    private static final long MAX_AGE_MS = 5_000;

    // Dva nezávislé příznaky. Ze stránky nečteme žádný text ani údaje o přivolání.
    static final String PROBE = "document.visibilityState === 'visible' ? "
        + "(document.querySelector('[data-hugo-volani]') ? 1 : 0) + "
        + "(document.querySelector('[data-hugo-vysetreni]') ? 2 : 0) : 0";

    private final LongSupplier clock;
    private long sequence;
    private long started;
    private long validUntil;
    private boolean calls;
    private boolean exam;

    WebCallState(LongSupplier clock) {
        this.clock = clock;
    }

    long begin() {
        started = clock.getAsLong();
        return ++sequence;
    }

    void reset() {
        ++sequence;
        calls = false;
        exam = false;
        validUntil = 0;
    }

    /** Starší výsledek nesmí přepsat novější ani prodloužit platnost předchozího. */
    boolean accept(long ticket, boolean current, String result) {
        if (ticket != sequence) return false;
        reset();
        long age = clock.getAsLong() - started;
        if (!current || age < 0 || age >= MAX_AGE_MS) return true;
        calls = "1".equals(result) || "3".equals(result);
        exam = "2".equals(result) || "3".equals(result);
        if (calls || exam) validUntil = started + MAX_AGE_MS;
        return true;
    }

    long remaining() {
        return Math.max(0, validUntil - clock.getAsLong());
    }

    boolean handlesCalls() {
        return calls && remaining() > 0;
    }

    boolean keepAwake() {
        return exam && remaining() > 0;
    }
}
