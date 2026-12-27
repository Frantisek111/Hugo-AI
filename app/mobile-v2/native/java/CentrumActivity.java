package cz.hugo.centrum;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.provider.Settings;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.nio.charset.StandardCharsets;
import java.util.Collections;

/**
 * Okno s HUGO Centrem. Načte mobilní rozhraní (/mobile-v2/web/), a když ho centrum ještě nemá, počítačové rozhraní.
 * Stránce dává most window.HugoAndroid (displej, relace, barvy lišt, odezva, oznámení) a řeší systémové Zpět.
 */
public final class CentrumActivity extends Activity {
    static final String MOBILNI_CESTA = "/mobile-v2/web/";
    private final Handler main = new Handler(Looper.getMainLooper());
    private String origin;
    private WebView web;
    private FrameLayout root;
    private boolean visible;
    private boolean asked;
    private AlertDialog connectionError;
    private boolean chceBdit;
    /** true = běží mobilní rozhraní s mostem; false = starší centrum, počítačové rozhraní */
    private boolean mobilni;
    /** zrovna je vidět naše místní stránka (připojování, chyba), ne centrum */
    private boolean lokalni = true;
    private boolean chybovaStranka;

    private boolean committed;
    private String checkedSession = "";
    private final WebCallState callState = new WebCallState(SystemClock::elapsedRealtime);
    private final Runnable expireWebState = this::applyWebState;

    private final Runnable watchWebState = new Runnable() {
        @Override public void run() {
            if (!visible || isFinishing()) return;
            String cookie = origin.equals(ServerAddress.read(CentrumActivity.this)) ? ServerAddress.sessionCookie(origin) : "";
            hlidatPrivolani(!cookie.isEmpty());
            if (cookie.isEmpty() || !canProbe()) resetWebState();
            else probe(cookie);
            main.postDelayed(this, WebCallState.POLL_MS);
        }
    };

    private void probe(String cookie) {
        if (!cookie.equals(checkedSession)) resetWebState();
        checkedSession = cookie;
        String url = web.getUrl();
        long ticket = callState.begin();
        try {
            web.evaluateJavascript(WebCallState.PROBE, result -> {
                // Relace ani adresa se do skriptu nepředávají. Po návratu znovu ověříme obojí.
                boolean current = canProbe() && url.equals(web.getUrl())
                    && origin.equals(ServerAddress.read(this))
                    && checkedSession.equals(ServerAddress.sessionCookie(origin));
                if (callState.accept(ticket, current, result)) applyWebState();
            });
        } catch (IllegalStateException unavailable) {
            resetWebState();
        }
    }

    private boolean canProbe() {
        return visible && committed && !isFinishing() && hasWindowFocus() && web != null && !lokalni
            && web.isShown() && web.getWindowVisibility() == View.VISIBLE && ServerAddress.sameOrigin(origin, web.getUrl());
    }

    private void resetWebState() {
        checkedSession = "";
        callState.reset();
        applyWebState();
    }

    private void applyWebState() {
        main.removeCallbacks(expireWebState);
        long remaining = callState.remaining();
        VolaniService.setWebReady(origin, checkedSession, callState.handlesCalls());
        if (!mobilni) awake(visible && callState.keepAwake());
        // Lhůta běží od posledního ověřeného dotazu, další pokusy ji bez odpovědi neposunou.
        if (remaining > 0) main.postDelayed(expireWebState, remaining);
    }

    private void leavePage() {
        committed = false;
        chceBdit = false;
        awake(false);
        resetWebState();
    }

    @Override public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (!hasFocus && visible) resetWebState();
    }

    @SuppressLint({"SetJavaScriptEnabled", "JavascriptInterface"})
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        origin = ServerAddress.read(this);
        if (origin.isEmpty()) {
            goToSetup();
            return;
        }

        // Kreslíme pod systémové lišty a odsazení řešíme sami, stejně na všech verzích Androidu.
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
        } else {
            getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
            getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
        }
        getWindow().setStatusBarColor(Color.TRANSPARENT);
        getWindow().setNavigationBarColor(Color.TRANSPARENT);

        root = new FrameLayout(this);
        root.setBackgroundColor(Color.rgb(248, 241, 232));
        web = new WebView(this);
        web.setSaveEnabled(false);
        web.setBackgroundColor(Color.TRANSPARENT);
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                // klávesnice: bez tohohle by na Androidu 15+ (vždy edge-to-edge) zakryla pole, do kterého se píše
                android.graphics.Insets ime = insets.getInsets(WindowInsets.Type.ime());
                view.setPadding(bars.left, bars.top, bars.right, Math.max(bars.bottom, ime.bottom));
            } else {
                view.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                    insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            }
            return Build.VERSION.SDK_INT >= 30 ? WindowInsets.CONSUMED : insets.consumeSystemWindowInsets();
        });
        setContentView(root);
        root.requestApplyInsets();
        barvyLisht(Color.rgb(248, 241, 232), false);

        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSupportMultipleWindows(false);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        settings.setUserAgentString(settings.getUserAgentString() + " HugoCentrumAndroid/" + verze());
        // Přivolání musí zaznít i bez předchozího klepnutí do stránky (telefon v kapse).
        settings.setMediaPlaybackRequiresUserGesture(false);
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);
        web.addJavascriptInterface(new Most(), "HugoAndroid");
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !ServerAddress.sameOrigin(origin, request.getUrl().toString());
            }

            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                String url = request.getUrl().toString();
                if (ServerAddress.sameOrigin(origin, url)) return null;
                return new WebResourceResponse("text/plain", "utf-8", 403, "Forbidden",
                    Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
            }

            @Override public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
                if (view != web) return;
                leavePage();
                if (lokalni && "about:blank".equals(url)) return;
                lokalni = false;
                chybovaStranka = false;
                if (!ServerAddress.sameOrigin(origin, url)) {
                    view.stopLoading();
                    chybaSpojeni();
                }
            }

            @Override public void onPageCommitVisible(WebView view, String url) {
                if (view == web && !lokalni && ServerAddress.sameOrigin(origin, url)
                    && url.equals(view.getUrl())) committed = true;
            }

            @Override public void doUpdateVisitedHistory(WebView view, String url, boolean reload) {
                // Změna cesty nebo fragmentu může proběhnout i bez onPageStarted.
                if (view == web) resetWebState();
            }

            @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                if (view != web) return true;
                leavePage();
                web = null;
                if (view.getParent() instanceof FrameLayout) ((FrameLayout) view.getParent()).removeView(view);
                view.destroy();
                showConnectionError();
                return true;
            }

            @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (view == web && request.isForMainFrame()) chybaSpojeni();
            }

            @Override public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse error) {
                if (view != web || !request.isForMainFrame()) return;
                // starší centrum mobilní rozhraní nemá: použijeme počítačové
                if (mobilni && error.getStatusCode() == 404) {
                    leavePage();
                    mobilni = false;
                    view.loadUrl(origin + "/");
                    return;
                }
                chybaSpojeni();
            }
        });
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::zpet);
        }
        nacist();
    }

    /** Zjistí, jestli centrum má mobilní rozhraní, a otevře ho. Mezitím ukazuje „Připojuji“. */
    private void nacist() {
        mistniStranka("Připojuji se k centru", origin, false);
        new Thread(() -> {
            Boolean ma = maMobilniRozhrani();
            main.post(() -> {
                if (web == null) return;
                if (ma == null) {
                    chybaSpojeni();
                    return;
                }
                mobilni = ma;
                web.loadUrl(origin + (ma ? MOBILNI_CESTA : "/"));
            });
        }, "hugo-sonda").start();
    }

    /** true = mobilní rozhraní je, false = jen počítačové, null = centrum neodpovídá. */
    private Boolean maMobilniRozhrani() {
        HttpURLConnection c = null;
        try {
            c = ServerAddress.request(origin, MOBILNI_CESTA, 6000);
            c.setRequestProperty("Accept", "text/html");
            int status = c.getResponseCode();
            if (status == 404) return false;
            if (status != 200) return null;
            // Vite vrací na neznámou cestu počítačovou stránku, proto hledáme značku mobilního rozhraní.
            try (InputStream in = c.getInputStream()) {
                byte[] buf = new byte[8192];
                int n = in.read(buf);
                String zacatek = n > 0 ? new String(buf, 0, n, StandardCharsets.UTF_8) : "";
                return zacatek.contains("hugo-mobil");
            }
        } catch (Exception e) {
            return null;
        } finally {
            if (c != null) c.disconnect();
        }
    }

    private void showConnectionError() {
        if (isFinishing() || isDestroyed() || connectionError != null) return;
        leavePage();
        if (web != null) web.setVisibility(View.INVISIBLE);
        connectionError = new AlertDialog.Builder(this)
            .setTitle("Centrum není dostupné")
            .setMessage("Zkontrolujte připojení k síti oddělení a zkuste to znovu. Po odhlášení znovu ověříte adresu Centra.")
            .setCancelable(false)
            .setPositiveButton("Zkusit znovu", (dialog, which) -> recreate())
            .setNeutralButton("Odhlásit", (dialog, which) -> resetServer())
            .create();
        connectionError.show();
    }

    private void chybaSpojeni() {
        if (isFinishing() || web == null) return;
        if (chybovaStranka) {
            showConnectionError();
            return;
        }
        mistniStranka("Centrum není dostupné",
            "Telefon se nespojil s " + origin + ". Zkontrolujte, že je ve Wi-Fi oddělení a že počítač s HUGO Centrem běží.", true);
    }

    /** Vlastní stránka místo systémového dialogu: stejný vzhled jako aplikace, tlačítka přes most. */
    private void mistniStranka(String nadpis, String text, boolean chyba) {
        leavePage();
        lokalni = true;
        chybovaStranka = chyba;
        String tlacitka = chyba
            ? "<button class=p onclick='HugoAndroid.retry()'>Zkusit znovu</button><button onclick='HugoAndroid.changeServer()'>Odhlásit z telefonu a obnovit připojení</button>"
            : "<div class=t aria-hidden=true></div>";
        String html = "<!doctype html><html lang=cs><head><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'>"
            + "<style>:root{color-scheme:light dark;--bg:#f8f1e8;--card:#fffcf8;--ink:#2a1a3b;--mut:#5e4e6b;--teal:#6548c7;--on:#fff;--rule:#cdbfb3}"
            + "@media(prefers-color-scheme:dark){:root{--bg:#1b1225;--card:#261a33;--ink:#f6eee4;--mut:#c9bccf;--teal:#b7a3f3;--on:#21123a;--rule:#4c3d5e}}"
            + "body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.45 system-ui,sans-serif;min-height:100vh;display:flex;flex-direction:column;padding:48px 20px 24px;box-sizing:border-box;gap:12px}"
            + "h1{font-size:28px;line-height:1.1;margin:0;letter-spacing:-.02em}p{margin:0;color:var(--mut);overflow-wrap:anywhere}"
            + ".k{display:flex;flex-direction:column;gap:8px;margin-top:auto}button{min-height:56px;border-radius:14px;border:1px solid var(--rule);background:var(--card);color:var(--ink);font:600 17px system-ui}"
            + "button.p{background:var(--teal);border-color:var(--teal);color:var(--on)}"
            + ".t{width:28px;height:28px;border-radius:50%;border:4px solid var(--teal);border-right-color:transparent;animation:r .9s linear infinite;margin:24px 0}"
            + "@keyframes r{to{transform:rotate(360deg)}}@media(prefers-reduced-motion:reduce){.t{animation:none}}"
            + "</style></head><body><h1>" + esc(nadpis) + "</h1><p>" + esc(text) + "</p><div class=k>" + tlacitka + "</div></body></html>";
        web.loadDataWithBaseURL("about:blank", html, "text/html", "utf-8", "about:blank");
    }

    private static String esc(String s) {
        return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;");
    }

    private void hlidatPrivolani(boolean signedIn) {
        if (signedIn) {
            if (Build.VERSION.SDK_INT >= 33 && !asked
                && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                asked = true;
                requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 35);
            }
            if (!VolaniService.running) startForegroundService(new Intent(this, VolaniService.class));
        } else {
            if (VolaniService.running) VolaniService.signOut(this);
            chceBdit = false;
            awake(false);
        }
    }

    private void awake(boolean on) {
        if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }

    private void barvyLisht(int barva, boolean tmave) {
        if (root != null) root.setBackgroundColor(barva);
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController c = getWindow().getInsetsController();
            if (c != null) {
                int svetle = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                c.setSystemBarsAppearance(tmave ? 0 : svetle, svetle);
            }
        } else {
            View decor = getWindow().getDecorView();
            int flags = decor.getSystemUiVisibility();
            int svetle = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            decor.setSystemUiVisibility(tmave ? flags & ~svetle : flags | svetle);
        }
    }

    private String verze() {
        try {
            return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
        } catch (PackageManager.NameNotFoundException e) {
            return "2";
        }
    }

    private void resetServer() {
        VolaniService.signOut(this);
        ServerAddress.save(this, "");
        CookieManager.getInstance().removeAllCookies(null);
        goToSetup();
    }

    private void goToSetup() {
        leavePage();
        startActivity(new Intent(this, MainActivity.class));
        finish();
    }

    /** Systémové Zpět: nejdřív stránka (zavřít list, o obrazovku zpět), pak historie, nakonec aplikace na pozadí. */
    private void zpet() {
        if (connectionError != null) return;
        if (web == null) {
            finish();
            return;
        }
        if (lokalni) {
            moveTaskToBack(true);
            return;
        }
        web.evaluateJavascript("(function(){try{return window.hugoBack?window.hugoBack():false}catch(e){return false}})()", r -> {
            if (web == null || !visible || "true".equals(r)) return;
            if (!mobilni && web.canGoBack()) web.goBack();
            else moveTaskToBack(true);
        });
    }

    @SuppressWarnings("deprecation")
    @Override public void onBackPressed() {
        // Android 13+ používá OnBackInvokedCallback (zaregistrovaný v onCreate); tohle je pro starší verze
        zpet();
    }

    @Override protected void onResume() {
        super.onResume();
        if (isFinishing()) return;
        if (!origin.equals(ServerAddress.read(this))) {
            goToSetup();
            return;
        }
        visible = true;
        resetWebState();
        awake(chceBdit);
        main.post(watchWebState);
    }

    @Override protected void onPause() {
        visible = false;
        resetWebState();
        awake(false);
        main.removeCallbacks(watchWebState);
        super.onPause();
    }

    @Override protected void onDestroy() {
        if (connectionError != null) connectionError.dismiss();
        main.removeCallbacksAndMessages(null);
        if (web != null) {
            web.removeJavascriptInterface("HugoAndroid");
            ((FrameLayout) web.getParent()).removeView(web);
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }

    /**
     * Most pro stránku. Volá se z vlákna WebView, proto vše přes hlavní vlákno. Smí ho používat jen stránka
     * z adresy centra nebo naše místní stránka: jiné adresy WebView ani nenačte (shouldInterceptRequest).
     */
    private final class Most {
        private void naHlavnim(Runnable r) {
            naHlavnim(false, r);
        }

        private void naHlavnim(boolean iChybovaStranka, Runnable r) {
            main.post(() -> {
                if (web == null) return;
                String url = web.getUrl();
                if (ServerAddress.sameOrigin(origin, url)
                    || (iChybovaStranka && lokalni && "about:blank".equals(url))) r.run();
            });
        }

        @JavascriptInterface public void keepAwake(boolean on) {
            naHlavnim(() -> {
                chceBdit = on;
                awake(visible && on);
            });
        }

        @JavascriptInterface public void session(boolean prihlaseno) {
            naHlavnim(() -> {
                String cookie = prihlaseno && origin.equals(ServerAddress.read(CentrumActivity.this))
                    ? ServerAddress.sessionCookie(origin) : "";
                hlidatPrivolani(!cookie.isEmpty());
                if (cookie.isEmpty() || !checkedSession.equals(cookie)) resetWebState();
            });
        }

        @JavascriptInterface public void setChrome(String barva, boolean tmave) {
            naHlavnim(() -> {
                try {
                    barvyLisht(Color.parseColor(barva.trim()), tmave);
                } catch (IllegalArgumentException spatnaBarva) {
                    barvyLisht(tmave ? Color.rgb(27, 18, 37) : Color.rgb(248, 241, 232), tmave);
                }
            });
        }

        @JavascriptInterface public void changeServer() {
            naHlavnim(true, CentrumActivity.this::resetServer);
        }

        @JavascriptInterface public void retry() {
            naHlavnim(true, CentrumActivity.this::nacist);
        }

        @JavascriptInterface public String serverAddress() {
            return origin;
        }

        @JavascriptInterface public String notificationState() {
            return VolaniService.stavOznameni(CentrumActivity.this);
        }

        @JavascriptInterface public void openNotificationSettings() {
            naHlavnim(() -> startActivity(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                .putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName())));
        }

        @JavascriptInterface public String version() {
            return verze();
        }

        @JavascriptInterface public void haptic(String druh) {
            naHlavnim(() -> {
                int k;
                if ("potvrzeni".equals(druh)) k = Build.VERSION.SDK_INT >= 30 ? HapticFeedbackConstants.CONFIRM : HapticFeedbackConstants.VIRTUAL_KEY;
                else if ("varovani".equals(druh)) k = Build.VERSION.SDK_INT >= 30 ? HapticFeedbackConstants.REJECT : HapticFeedbackConstants.LONG_PRESS;
                else k = HapticFeedbackConstants.KEYBOARD_TAP;
                web.performHapticFeedback(k);
            });
        }
    }
}
