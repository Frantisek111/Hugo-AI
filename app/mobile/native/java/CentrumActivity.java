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
import android.view.WindowInsets;
import android.view.WindowManager;
import android.webkit.CookieManager;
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
    private final Runnable watchWebState = new Runnable() {
        @Override public void run() {
            if (!visible || web == null) return;
            boolean signedIn = !ServerAddress.sessionCookie(origin).isEmpty();
            if (signedIn) {
                if (Build.VERSION.SDK_INT >= 33 && !asked
                    && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                    asked = true;
                    requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 35);
                }
                if (!VolaniService.running) startForegroundService(new Intent(CentrumActivity.this, VolaniService.class));
            } else if (VolaniService.running) {
                stopService(new Intent(CentrumActivity.this, VolaniService.class));
            }
            String url = web.getUrl();
            if (signedIn && url != null && ServerAddress.sameOrigin(origin, url)) {
                web.evaluateJavascript("Boolean(document.querySelector('[data-hugo-vysetreni]'))", result -> awake(visible && "true".equals(result)));
            } else {
                awake(false);
            }
            main.postDelayed(this, 1800);
        }
    };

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
                if (!ServerAddress.sameOrigin(origin, url)) {
                    view.stopLoading();
                    showConnectionError();
                }
            }

            @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) showConnectionError();
            }

            @Override public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse error) {
                if (request.isForMainFrame()) showConnectionError();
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
        if (isFinishing() || (connectionError != null && connectionError.isShowing())) return;
        connectionError = new AlertDialog.Builder(this)
            .setTitle("Centrum není dostupné")
            .setMessage("Zkontrolujte připojení k síti oddělení a dostupnost Centra. Po odhlášení budete muset znovu ověřit připojení.")
            .setPositiveButton("Zkusit znovu", (dialog, which) -> web.loadUrl(origin + "/"))
            .setNeutralButton("Odhlásit", (dialog, which) -> resetServer())
            .create();
        connectionError.show();
    }

    private void resetServer() {
        stopService(new Intent(this, VolaniService.class));
        ServerAddress.save(this, "");
        CookieManager.getInstance().removeAllCookies(null);
        goToSetup();
    }

    private void goToSetup() {
        startActivity(new Intent(this, MainActivity.class));
        finish();
    }

    @Override protected void onResume() {
        super.onResume();
        if (web == null) return;
        if (!origin.equals(ServerAddress.read(this))) {
            goToSetup();
            return;
        }
        visible = true;
        VolaniService.setVisible(true);
        main.post(watchWebState);
    }

    @Override protected void onPause() {
        visible = false;
        VolaniService.setVisible(false);
        awake(false);
        main.removeCallbacks(watchWebState);
        super.onPause();
    }

    @Override public void onBackPressed() {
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
        if (connectionError != null) connectionError.dismiss();
        if (web != null) {
            ((FrameLayout) web.getParent()).removeView(web);
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }
}
