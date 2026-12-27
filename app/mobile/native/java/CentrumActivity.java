package cz.hugo.centrum;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import java.io.ByteArrayInputStream;
import java.util.Collections;

public final class CentrumActivity extends Activity {
    private final Handler main = new Handler(Looper.getMainLooper());
    private String origin;
    private WebView web;
    private boolean visible;
    private boolean asked;
    private AlertDialog connectionError;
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
        return visible && committed && !isFinishing() && hasWindowFocus() && web != null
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
        awake(visible && callState.keepAwake());
        // Lhůta běží od posledního ověřeného dotazu, další pokusy ji bez odpovědi neposunou.
        if (remaining > 0) main.postDelayed(expireWebState, remaining);
    }

    private void leavePage() {
        committed = false;
        resetWebState();
    }

    @Override public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (!hasFocus && visible) resetWebState();
    }

    private void hlidatPrivolani(boolean signedIn) {
        if (signedIn) {
            if (Build.VERSION.SDK_INT >= 33 && !asked
                && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                asked = true;
                requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 35);
            }
            if (!VolaniService.running) startForegroundService(new Intent(this, VolaniService.class));
        } else if (VolaniService.running) {
            VolaniService.signOut(this);
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        origin = ServerAddress.read(this);
        if (origin.isEmpty()) {
            goToSetup();
            return;
        }

        FrameLayout root = new FrameLayout(this);
        web = new WebView(this);
        web.setSaveEnabled(false);
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            } else {
                view.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                    insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            }
            return Build.VERSION.SDK_INT >= 30 ? WindowInsets.CONSUMED : insets.consumeSystemWindowInsets();
        });
        setContentView(root);
        root.requestApplyInsets();
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSupportMultipleWindows(false);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        settings.setUserAgentString(settings.getUserAgentString() + " HugoCentrumAndroid/1.0");
        settings.setMediaPlaybackRequiresUserGesture(true);
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);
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
                if (!ServerAddress.sameOrigin(origin, url)) {
                    view.stopLoading();
                    showConnectionError();
                }
            }

            @Override public void onPageCommitVisible(WebView view, String url) {
                if (view == web && connectionError == null && ServerAddress.sameOrigin(origin, url)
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
                if (view == web && request.isForMainFrame()) showConnectionError();
            }

            @Override public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse error) {
                if (view == web && request.isForMainFrame()) showConnectionError();
            }
        });
        // Po obnovení procesu nikdy nenačítat starou historii z jiného nasazení.
        web.loadUrl(origin + "/");
    }

    private void awake(boolean on) {
        if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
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

    @Override protected void onResume() {
        super.onResume();
        if (isFinishing()) return;
        if (!origin.equals(ServerAddress.read(this))) {
            goToSetup();
            return;
        }
        visible = true;
        resetWebState();
        main.post(watchWebState);
    }

    @Override protected void onPause() {
        visible = false;
        resetWebState();
        awake(false);
        main.removeCallbacks(watchWebState);
        super.onPause();
    }

    @Override public void onBackPressed() {
        if (connectionError != null) return;
        if (web != null && web.canGoBack()) {
            web.goBack();
            return;
        }
        new AlertDialog.Builder(this).setTitle(R.string.app_name)
            .setMessage("Na pozadí zůstane telefon připojený. Po odhlášení přestanou chodit přivolání.")
            .setNegativeButton("Zůstat", null)
            .setNeutralButton("Odhlásit", (dialog, which) -> resetServer())
            .setPositiveButton("Na pozadí", (dialog, which) -> moveTaskToBack(true))
            .show();
    }

    @Override protected void onDestroy() {
        main.removeCallbacksAndMessages(null);
        if (connectionError != null) connectionError.dismiss();
        if (web != null) {
            ((FrameLayout) web.getParent()).removeView(web);
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }
}
