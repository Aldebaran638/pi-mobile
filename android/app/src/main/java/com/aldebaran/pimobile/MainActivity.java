package com.aldebaran.pimobile;

import android.app.Activity;
import android.content.ComponentName;
import android.content.Intent;
import android.content.ServiceConnection;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.IBinder;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewConfiguration;
import android.webkit.JavascriptInterface;
import android.webkit.JsResult;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.TextView;
import android.widget.Toast;

import java.util.ArrayList;
import java.util.List;

/** Displays π Mobile through the embedded ZeroTier relay. */
public class MainActivity extends Activity {

    static final String HOST = "10.252.221.218"; // Windows 主机的 ZeroTier IP(portproxy → WSL)
    static final String TOKEN = "5dac13c8ec65e71992fb4285f80221d2"; // 内嵌 token → 跳过输入页
    static final int PORT_STABLE = 4780;
    static final int PORT_DEV = 4781;
    static final String PREF = "pimobile";
    static final String KEY_PORT = "port";
    static final int REQ_FILECHOOSER = 4242;

    private WebView webView;
    private ValueCallback<Uri[]> fileCb;
    private CompletionService completionService;
    private boolean bound;
    private boolean resumed;
    private String visibleSession = "";
    private String pageUrl;
    private boolean reloadRequested = true;
    private final ServiceConnection serviceConnection = new ServiceConnection() {
        @Override public void onServiceConnected(ComponentName name, IBinder binder) {
            completionService = ((CompletionService.LocalBinder) binder).service();
            if (reloadRequested) loadPort(currentPort());
            connectPage();
            webView.evaluateJavascript("typeof reportVisibleSession === 'function' && reportVisibleSession()", null);
        }

        @Override public void onServiceDisconnected(ComponentName name) {
            completionService = null;
            reloadRequested = true;
        }
    };
    private FrameLayout content;
    private TextView ball;
    private View menuBackdrop;
    private TextView[] actions;
    private float ballHeight = 0.50f;
    private static final String KEY_BALL_HEIGHT = "ball_height";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        webView = CompletionService.page(this);
        pageUrl = "http://127.0.0.1:" + ZTProxy.localPort(currentPort()) + "/?token=" + TOKEN;
        reloadRequested = !pageUrl.equals(webView.getUrl());
        WebSettings ws = webView.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        ws.setDatabaseEnabled(true);
        ws.setAllowFileAccess(true);
        ws.setAllowContentAccess(true);
        ws.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        ws.setCacheMode(WebSettings.LOAD_DEFAULT);
        ws.setLoadWithOverviewMode(true);
        ws.setUseWideViewPort(true);

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return pageAssetResponse(request);
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame() && request.getUrl().toString().equals(pageUrl)) {
                    reloadRequested = true;
                }
            }
        });
        android.webkit.ServiceWorkerController.getInstance().setServiceWorkerClient(
                new android.webkit.ServiceWorkerClient() {
                    @Override
                    public WebResourceResponse shouldInterceptRequest(WebResourceRequest request) {
                        return pageAssetResponse(request);
                    }
                });
        webView.addJavascriptInterface(new SessionVisibility(), "PiMobileAndroid");

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> cb, FileChooserParams params) {
                if (fileCb != null) { fileCb.onReceiveValue(null); fileCb = null; }
                fileCb = cb;
                openDocumentPicker();
                return true;
            }
            @Override
            public boolean onJsAlert(WebView view, String url, String msg, JsResult result) { result.confirm(); return true; }
        });

        setContentView(createContent());
        Intent service = new Intent(this, CompletionService.class);
        if (Build.VERSION.SDK_INT >= 26) startForegroundService(service);
        else startService(service);
        bound = bindService(service, serviceConnection, BIND_AUTO_CREATE);

        if (Build.VERSION.SDK_INT >= 33
                && checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
                && !getSharedPreferences(PREF, MODE_PRIVATE).getBoolean("asked_notifications", false)) {
            getSharedPreferences(PREF, MODE_PRIVATE).edit().putBoolean("asked_notifications", true).apply();
            requestPermissions(new String[]{android.Manifest.permission.POST_NOTIFICATIONS}, 4243);
        }
    }

    private WebResourceResponse pageAssetResponse(WebResourceRequest request) {
        Uri uri = request.getUrl();
        if (!"GET".equals(request.getMethod()) || !"127.0.0.1".equals(uri.getHost())
                || (uri.getPort() != ZTProxy.localPort(PORT_STABLE)
                && uri.getPort() != ZTProxy.localPort(PORT_DEV))) return null;
        String path = uri.getPath();
        if (path == null || path.startsWith("/api/") || path.equals("/ws")) return null;
        String asset = path.equals("/") ? "index.html" : path.substring(1);
        if (asset.contains("..") || asset.contains("/")) return null;
        String mime;
        if (asset.endsWith(".html")) mime = "text/html";
        else if (asset.endsWith(".js")) mime = "application/javascript";
        else if (asset.endsWith(".css")) mime = "text/css";
        else if (asset.endsWith(".png")) mime = "image/png";
        else if (asset.endsWith(".webmanifest")) mime = "application/manifest+json";
        else return null;
        try {
            return new WebResourceResponse(mime, "UTF-8", getAssets().open(asset));
        } catch (java.io.IOException error) {
            return null;
        }
    }


    private FrameLayout createContent() {
        content = new FrameLayout(this);
        content.setBackgroundColor(Color.BLACK);
        content.addView(webView, new FrameLayout.LayoutParams(-1, -1));
        menuBackdrop = new View(this);
        menuBackdrop.setBackgroundColor(0x26000000);
        menuBackdrop.setOnClickListener(view -> showWheel(false));
        menuBackdrop.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        content.addView(menuBackdrop, new FrameLayout.LayoutParams(-1, -1));

        actions = new TextView[] {
            wheelButton("4780", "切换到 4780 稳定版", () -> selectPort(PORT_STABLE), 52),
            wheelButton("刷新", "刷新网页", this::refreshPage, 52),
            wheelButton("4781", "切换到 4781 开发版", () -> selectPort(PORT_DEV), 52)
        };
        ball = wheelButton("•••", "展开操作轮盘", () -> showWheel(!wheelOpen()), 38);
        ballHeight = getSharedPreferences(PREF, MODE_PRIVATE).getFloat(KEY_BALL_HEIGHT, 0.50f);
        ball.setOnTouchListener(new View.OnTouchListener() {
            private float downY;
            private float initialY;
            private boolean dragging;
            private final int touchSlop = ViewConfiguration.get(MainActivity.this).getScaledTouchSlop();

            @Override
            public boolean onTouch(View view, MotionEvent event) {
                switch (event.getActionMasked()) {
                    case MotionEvent.ACTION_DOWN:
                        downY = event.getRawY();
                        initialY = ball.getY();
                        dragging = false;
                        return true;
                    case MotionEvent.ACTION_MOVE:
                        float delta = event.getRawY() - downY;
                        if (!dragging && Math.abs(delta) > touchSlop) {
                            dragging = true;
                            showWheel(false);
                        }
                        if (dragging && content.getHeight() > 0) {
                            ballHeight = (initialY + dp(19) + delta) / content.getHeight();
                            positionWheel();
                        }
                        return true;
                    case MotionEvent.ACTION_UP:
                        if (dragging) {
                            getSharedPreferences(PREF, MODE_PRIVATE).edit()
                                    .putFloat(KEY_BALL_HEIGHT, ballHeight).apply();
                        } else {
                            view.performClick();
                        }
                        return true;
                    case MotionEvent.ACTION_CANCEL:
                        return true;
                    default:
                        return false;
                }
            }
        });
        content.addOnLayoutChangeListener((view, l, t, r, b, oldL, oldT, oldR, oldB) -> positionWheel());
        showWheel(false);
        return content;
    }

    private TextView wheelButton(String label, String description, Runnable action, int size) {
        TextView button = new TextView(this);
        button.setText(label);
        button.setTextSize(13);
        button.setTextColor(Color.WHITE);
        button.setGravity(Gravity.CENTER);
        button.setContentDescription(description);
        button.setFocusable(true);
        button.setBackground(circle(0xe62d3748));
        button.setOnClickListener(view -> action.run());
        content.addView(button, new FrameLayout.LayoutParams(dp(size), dp(size)));
        return button;
    }

    private GradientDrawable circle(int color) {
        GradientDrawable background = new GradientDrawable();
        background.setShape(GradientDrawable.OVAL);
        background.setColor(color);
        return background;
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private void positionWheel() {
        int height = content.getHeight();
        if (height == 0) return;
        int inset = Math.min(dp(100), height / 2);
        float center = Math.max(inset, Math.min(height - inset, height * ballHeight));
        ballHeight = center / height;
        ball.setX(dp(4));
        ball.setY(center - dp(19));
        int spread = Math.min(dp(65), Math.max(0, inset - dp(26)));
        actions[0].setX(dp(48));
        actions[0].setY(center - spread - dp(26));
        actions[1].setX(dp(86));
        actions[1].setY(center - dp(26));
        actions[2].setX(dp(48));
        actions[2].setY(center + spread - dp(26));
    }

    private boolean wheelOpen() {
        return menuBackdrop.getVisibility() == View.VISIBLE;
    }

    private void showWheel(boolean open) {
        menuBackdrop.setVisibility(open ? View.VISIBLE : View.GONE);
        for (TextView action : actions) action.setVisibility(open ? View.VISIBLE : View.GONE);
        ball.setText(open ? "×" : "•••");
        ball.setContentDescription(open ? "收起操作轮盘" : "展开操作轮盘");
        actions[0].setBackground(circle(currentPort() == PORT_STABLE ? 0xff3853ad : 0xff2d3748));
        actions[2].setBackground(circle(currentPort() == PORT_DEV ? 0xff3853ad : 0xff2d3748));
    }

    private void selectPort(int port) {
        if (port != currentPort()) {
            getSharedPreferences(PREF, MODE_PRIVATE).edit().putInt(KEY_PORT, port).apply();
            startZT();
        }
        showWheel(false);
    }

    private void refreshPage() {
        showWheel(false);
        reloadRequested = true;
        if (completionService != null) completionService.requestHealthCheck(true);
    }

    private void loadPort(int port) {
        visibleSession = "";
        reportViewing();
        webView.stopLoading();
        reloadRequested = false;
        pageUrl = "http://127.0.0.1:" + ZTProxy.localPort(port) + "/?token=" + TOKEN;
        webView.loadUrl(pageUrl);
    }

    private void startZT() {
        if (completionService == null) return;
        reloadRequested = true;
        connectPage();
    }

    private void connectPage() {
        if (completionService == null) return;
        int port = currentPort();
        completionService.connect(port, () -> {
            if (reloadRequested && !isDestroyed() && currentPort() == port) loadPort(port);
        }, this::showConnectionError);
        completionService.requestHealthCheck(false);
    }

    public final class SessionVisibility {
        @JavascriptInterface
        public void viewing(String sessionFile) {
            runOnUiThread(() -> {
                String url = webView.getUrl();
                if (url == null || !url.startsWith("http://127.0.0.1:" + ZTProxy.localPort(currentPort()) + "/")) return;
                visibleSession = sessionFile == null ? "" : sessionFile;
                reportViewing();
            });
        }
    }

    private void reportViewing() {
        if (completionService != null) completionService.viewing(currentPort(), resumed ? visibleSession : "");
    }

    @Override
    protected void onResume() {
        super.onResume();
        resumed = true;
        reportViewing();
        if (completionService != null) completionService.requestHealthCheck(false);
    }

    @Override
    protected void onPause() {
        resumed = false;
        reportViewing();
        super.onPause();
    }

    private void showConnectionError(String message) {
        if (!resumed || isDestroyed()) return;
        Toast.makeText(this, "连接暂时不可用，正在自动重试", Toast.LENGTH_LONG).show();
    }

    private void openDocumentPicker() {
        try {
            Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
            intent.setType("*/*");
            startActivityForResult(intent, REQ_FILECHOOSER);
        } catch (Exception e) {
            Toast.makeText(this, "打开文件选择器失败: " + e.getMessage(), Toast.LENGTH_LONG).show();
            if (fileCb != null) { fileCb.onReceiveValue(null); fileCb = null; }
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_FILECHOOSER) {
            Uri[] results = null;
            if (resultCode == RESULT_OK && data != null) {
                List<Uri> uris = new ArrayList<>();
                if (data.getClipData() != null) {
                    for (int i = 0; i < data.getClipData().getItemCount(); i++) {
                        Uri u = data.getClipData().getItemAt(i).getUri();
                        if (u != null) uris.add(u);
                    }
                } else if (data.getData() != null) {
                    uris.add(data.getData());
                }
                if (!uris.isEmpty()) results = uris.toArray(new Uri[0]);
            }
            if (fileCb != null) { fileCb.onReceiveValue(results); fileCb = null; }
        }
    }

    private int currentPort() {
        return getSharedPreferences(PREF, MODE_PRIVATE).getInt(KEY_PORT, PORT_STABLE);
    }

    @Override
    protected void onDestroy() {
        if (completionService != null) completionService.detach();
        if (bound) unbindService(serviceConnection);
        webView.removeJavascriptInterface("PiMobileAndroid");
        webView.setWebChromeClient(null);
        if (webView.getParent() instanceof android.view.ViewGroup) {
            ((android.view.ViewGroup) webView.getParent()).removeView(webView);
        }
        super.onDestroy();
    }

    @Override
    public void onBackPressed() {
        if (wheelOpen()) showWheel(false);
        else if (webView != null && webView.canGoBack()) webView.goBack();
        else moveTaskToBack(true);
    }
}
