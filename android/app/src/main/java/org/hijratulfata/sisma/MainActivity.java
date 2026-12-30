package org.hijratulfata.sisma;

import android.Manifest;
import android.app.DownloadManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.webkit.CookieManager;
import android.webkit.URLUtil;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;
import androidx.activity.OnBackPressedCallback;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    public static final String NOTIFICATION_CHANNEL_ID = SismaNotificationChecker.NOTIFICATION_CHANNEL_ID;
    private static final int REQ_POST_NOTIFICATIONS = 4091;
    private static final String REMOTE_APP_URL = "https://sisma.shahrur234.workers.dev/";
    private static final String OFFLINE_FALLBACK_URL = "file:///android_asset/public/offline.html";
    private static volatile boolean appInForeground = false;
    private volatile boolean triedCacheFallback = false;
    private volatile boolean loadedOfflineFallback = false;
    private OnBackPressedCallback backPressedCallback;
    private long lastFallbackBackPressMs = 0L;
    private View topStatusStrip;
    private volatile int lastTopInsetDp = 0;

    public int getLastTopInsetDp() {
        return lastTopInsetDp;
    }

    private void injectSafeAreaTopIntoWebView(int topDp) {
        if (bridge == null || bridge.getWebView() == null) return;
        final String js = "(function(){try{document.documentElement.style.setProperty('--safe-top','"
            + Math.max(0, topDp) + "px');}catch(e){}})()";
        bridge.getWebView().post(() -> {
            if (bridge != null && bridge.getWebView() != null) {
                bridge.getWebView().evaluateJavascript(js, null);
            }
        });
    }

    public static boolean isAppInForeground() {
        return appInForeground;
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(SismaNativePlugin.class);
        super.onCreate(savedInstanceState);
        configureOfflineResilientWebView();
        applySystemBarInsetsAndColors();
        setupBackNavigation();
        SismaNotificationChecker.ensureChannels(this);
        ensureNotificationPermissionAndStartService();
        handleAuthDeepLinkIntent(getIntent());
    }

    @SuppressWarnings("deprecation")
    private boolean isNetworkConnected() {
        try {
            ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) return false;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                Network active = cm.getActiveNetwork();
                if (active == null) return false;
                NetworkCapabilities caps = cm.getNetworkCapabilities(active);
                return caps != null && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
            } else {
                NetworkInfo info = cm.getActiveNetworkInfo();
                return info != null && info.isConnected();
            }
        } catch (Exception e) {
            return false;
        }
    }

    private boolean isNetworkFailureCode(int errorCode) {
        return errorCode == WebViewClient.ERROR_HOST_LOOKUP
            || errorCode == WebViewClient.ERROR_CONNECT
            || errorCode == WebViewClient.ERROR_TIMEOUT
            || errorCode == WebViewClient.ERROR_IO
            || errorCode == WebViewClient.ERROR_FAILED_SSL_HANDSHAKE
            || errorCode == WebViewClient.ERROR_PROXY_AUTHENTICATION
            || !isNetworkConnected();
    }

    private void handleMainFrameNetworkError(WebView view, String failingUrl, int errorCode) {
        if (view == null) return;
        if (failingUrl != null && failingUrl.startsWith("file:///android_asset/")) return;
        if (!isNetworkFailureCode(errorCode)) return;

        WebSettings settings = view.getSettings();
        if (!triedCacheFallback) {
            triedCacheFallback = true;
            settings.setCacheMode(WebSettings.LOAD_CACHE_ELSE_NETWORK);
            view.post(() -> {
                if (bridge != null && bridge.getWebView() != null) {
                    bridge.getWebView().loadUrl(REMOTE_APP_URL);
                }
            });
            return;
        }

        if (!loadedOfflineFallback) {
            loadedOfflineFallback = true;
            view.post(() -> {
                if (bridge != null && bridge.getWebView() != null) {
                    bridge.getWebView().loadUrl(OFFLINE_FALLBACK_URL);
                }
            });
        }
    }

    private void configureOfflineResilientWebView() {
        if (bridge == null || bridge.getWebView() == null) return;
        final WebView webView = bridge.getWebView();
        final WebSettings settings = webView.getSettings();
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);

        boolean connected = isNetworkConnected();
        settings.setCacheMode(connected ? WebSettings.LOAD_DEFAULT : WebSettings.LOAD_CACHE_ELSE_NETWORK);

        webView.setWebViewClient(new BridgeWebViewClient(bridge) {
            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && request != null && request.isForMainFrame()) {
                    String failingUrl = request.getUrl() != null ? request.getUrl().toString() : "";
                    int errorCode = error != null ? error.getErrorCode() : WebViewClient.ERROR_CONNECT;
                    if (!failingUrl.startsWith("file:///android_asset/") && isNetworkFailureCode(errorCode)) {
                        handleMainFrameNetworkError(view, failingUrl, errorCode);
                        return;
                    }
                }
                super.onReceivedError(view, request, error);
            }

            @SuppressWarnings("deprecation")
            @Override
            public void onReceivedError(WebView view, int errorCode, String description, String failingUrl) {
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
                    if (failingUrl != null && !failingUrl.startsWith("file:///android_asset/") && isNetworkFailureCode(errorCode)) {
                        handleMainFrameNetworkError(view, failingUrl, errorCode);
                        return;
                    }
                }
                super.onReceivedError(view, errorCode, description, failingUrl);
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                if (url != null && url.startsWith("https://sisma.shahrur234.workers.dev") && isNetworkConnected()) {
                    triedCacheFallback = false;
                    loadedOfflineFallback = false;
                    if (view != null) {
                        view.getSettings().setCacheMode(WebSettings.LOAD_DEFAULT);
                    }
                }
            }
        });

        webView.setDownloadListener((url, userAgent, contentDisposition, mimeType, contentLength) -> {
            if (url == null || url.trim().isEmpty()) return;
            try {
                String trimmed = url.trim();
                if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
                    String fileName = URLUtil.guessFileName(trimmed, contentDisposition, mimeType);
                    DownloadManager.Request req = new DownloadManager.Request(Uri.parse(trimmed));
                    req.setMimeType(mimeType);
                    String cookies = CookieManager.getInstance().getCookie(trimmed);
                    if (cookies != null && !cookies.isEmpty()) {
                        req.addRequestHeader("cookie", cookies);
                    }
                    if (userAgent != null && !userAgent.isEmpty()) {
                        req.addRequestHeader("User-Agent", userAgent);
                    }
                    req.setDescription("Mengunduh file dari SISMA...");
                    req.setTitle(fileName);
                    req.allowScanningByMediaScanner();
                    req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                    req.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, fileName);
                    DownloadManager dm = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
                    if (dm != null) {
                        dm.enqueue(req);
                        Toast.makeText(this, "Mengunduh " + fileName + "...", Toast.LENGTH_SHORT).show();
                        return;
                    }
                }
            } catch (Exception ignored) {
                // Fallback below
            }
            try {
                if (url.startsWith("http://") || url.startsWith("https://")) {
                    Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                    startActivity(intent);
                }
            } catch (Exception ignored) {
                Toast.makeText(this, "Tidak dapat mengunduh file di perangkat ini.", Toast.LENGTH_SHORT).show();
            }
        });

        if (!connected) {
            triedCacheFallback = true;
            webView.post(() -> {
                if (bridge != null && bridge.getWebView() != null) {
                    bridge.getWebView().loadUrl(REMOTE_APP_URL);
                }
            });
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleAuthDeepLinkIntent(intent);
    }

    private void handleAuthDeepLinkIntent(Intent intent) {
        if (intent == null || !Intent.ACTION_VIEW.equals(intent.getAction())) return;
        Uri data = intent.getData();
        if (data == null) return;
        if (!"org.hijratulfata.sisma".equals(data.getScheme()) || !"auth".equals(data.getHost())) {
            return;
        }
        String rawUrl = data.toString();
        SismaNativePlugin.setPendingAuthCallbackUrl(rawUrl);
        if (bridge != null && bridge.getWebView() != null) {
            final String quotedUrl = JSONObject.quote(rawUrl);
            bridge.getWebView().post(() -> {
                if (bridge != null && bridge.getWebView() != null) {
                    bridge.getWebView().evaluateJavascript(
                        "(function(){ try { window.dispatchEvent(new CustomEvent('sisma:native-auth-callback', { detail: { url: " + quotedUrl + " } })); } catch(e) {} })()",
                        null
                    );
                }
            });
        }
    }

    private void handleFallbackExitConfirmation() {
        long now = System.currentTimeMillis();
        if (now - lastFallbackBackPressMs > 2000L) {
            lastFallbackBackPressMs = now;
            Toast.makeText(
                this,
                "Tekan kembali sekali lagi untuk keluar",
                Toast.LENGTH_SHORT
            ).show();
            return;
        }
        lastFallbackBackPressMs = 0L;
        moveTaskToBack(true);
    }

    private void setupBackNavigation() {
        backPressedCallback = new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (bridge != null && bridge.getWebView() != null) {
                    bridge.getWebView().evaluateJavascript(
                        "(function(){ try { return typeof window.__sismaHandleBackPress === 'function' ? window.__sismaHandleBackPress() : 'missing'; } catch(e) { return 'missing'; } })()",
                        value -> {
                            String trimmed = value == null ? "" : value.trim();
                            if ("true".equals(trimmed) || "\"true\"".equals(trimmed)) {
                                lastFallbackBackPressMs = 0L;
                                return;
                            }
                            if ("false".equals(trimmed) || "\"false\"".equals(trimmed)) {
                                lastFallbackBackPressMs = 0L;
                                moveTaskToBack(true);
                                return;
                            }
                            if (bridge != null && bridge.getWebView() != null && bridge.getWebView().canGoBack()) {
                                lastFallbackBackPressMs = 0L;
                                bridge.getWebView().goBack();
                                return;
                            }
                            handleFallbackExitConfirmation();
                        }
                    );
                } else {
                    handleFallbackExitConfirmation();
                }
            }
        };
        getOnBackPressedDispatcher().addCallback(this, backPressedCallback);
    }

    @SuppressWarnings("deprecation")
    public void updateStatusBarColor(final int color) {
        runOnUiThread(() -> {
            Window window = getWindow();
            // Keep status bar truly transparent for edge-to-edge WebView content (login wallpaper, sky, dimmed sheets).
            window.setStatusBarColor(Color.TRANSPARENT);
            if (topStatusStrip != null) {
                topStatusStrip.setBackgroundColor(Color.TRANSPARENT);
            }
            WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, window.getDecorView());
            if (controller != null) {
                controller.setAppearanceLightStatusBars(false);
            }
        });
    }

    @SuppressWarnings("deprecation")
    private void applySystemBarInsetsAndColors() {
        Window window = getWindow();
        WindowCompat.setDecorFitsSystemWindows(window, false);
        window.setStatusBarColor(Color.TRANSPARENT);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            window.setNavigationBarColor(0xFFFFFFFF);
        } else {
            window.setNavigationBarColor(0xFF000000);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.setStatusBarContrastEnforced(false);
            window.setNavigationBarContrastEnforced(false);
        }

        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, window.getDecorView());
        if (controller != null) {
            controller.setAppearanceLightStatusBars(false);
            controller.setAppearanceLightNavigationBars(true);
        }

        View root = findViewById(android.R.id.content);
        if (!(root instanceof FrameLayout)) return;
        FrameLayout contentView = (FrameLayout) root;
        contentView.setBackgroundColor(Build.VERSION.SDK_INT >= Build.VERSION_CODES.O ? 0xFFFFFFFF : 0xFF000000);

        final View webRoot = contentView.getChildCount() > 0 ? contentView.getChildAt(0) : null;
        topStatusStrip = new View(this);
        topStatusStrip.setBackgroundColor(Color.TRANSPARENT);
        contentView.addView(
            topStatusStrip,
            0,
            new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, Gravity.TOP)
        );

        ViewCompat.setOnApplyWindowInsetsListener(contentView, (v, windowInsets) -> {
            Insets sysBars = windowInsets.getInsets(
                WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
            );
            Insets ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime());
            int bottomInset = Math.max(sysBars.bottom, ime.bottom);

            ViewGroup.LayoutParams stripLp = topStatusStrip.getLayoutParams();
            if (stripLp != null && stripLp.height != sysBars.top) {
                stripLp.height = sysBars.top;
                topStatusStrip.setLayoutParams(stripLp);
            }

            float density = getResources().getDisplayMetrics().density;
            int topDp = density > 0f ? Math.round(sysBars.top / density) : 0;
            lastTopInsetDp = topDp;
            injectSafeAreaTopIntoWebView(topDp);

            if (webRoot != null && webRoot.getLayoutParams() instanceof ViewGroup.MarginLayoutParams) {
                ViewGroup.MarginLayoutParams lp = (ViewGroup.MarginLayoutParams) webRoot.getLayoutParams();
                // Keep topMargin = 0 so the WebView renders edge-to-edge behind the transparent status bar.
                if (lp.topMargin != 0
                    || lp.bottomMargin != bottomInset
                    || lp.leftMargin != sysBars.left
                    || lp.rightMargin != sysBars.right) {
                    lp.setMargins(sysBars.left, 0, sysBars.right, bottomInset);
                    webRoot.setLayoutParams(lp);
                }
            }
            return WindowInsetsCompat.CONSUMED;
        });
        ViewCompat.requestApplyInsets(contentView);
    }

    @Override
    public void onResume() {
        super.onResume();
        appInForeground = true;
        if (backPressedCallback != null) {
            backPressedCallback.setEnabled(true);
        }
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        if (controller != null) {
            controller.setAppearanceLightStatusBars(false);
            controller.setAppearanceLightNavigationBars(true);
        }
        injectSafeAreaTopIntoWebView(lastTopInsetDp);
        if (bridge != null && bridge.getWebView() != null) {
            boolean connected = isNetworkConnected();
            WebView webView = bridge.getWebView();
            webView.getSettings().setCacheMode(connected ? WebSettings.LOAD_DEFAULT : WebSettings.LOAD_CACHE_ELSE_NETWORK);
            if (connected && loadedOfflineFallback) {
                triedCacheFallback = false;
                loadedOfflineFallback = false;
                webView.loadUrl(REMOTE_APP_URL);
            }
        }
        SismaNotificationChecker.ensureChannels(this);
        SismaNotificationService.startIfPermitted(this);
    }

    @Override
    public void onPause() {
        appInForeground = false;
        SismaNotificationService.startIfPermitted(this);
        super.onPause();
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_POST_NOTIFICATIONS) {
            SismaNotificationChecker.ensureChannels(this);
            SismaNotificationService.startIfPermitted(this);
        }
    }

    private void ensureNotificationPermissionAndStartService() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) {
                ActivityCompat.requestPermissions(
                    this,
                    new String[]{Manifest.permission.POST_NOTIFICATIONS},
                    REQ_POST_NOTIFICATIONS
                );
                return;
            }
        }
        SismaNotificationChecker.ensureChannels(this);
        SismaNotificationService.startIfPermitted(this);
    }
}
