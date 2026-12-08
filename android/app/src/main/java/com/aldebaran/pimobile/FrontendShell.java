package com.aldebaran.pimobile;

import android.content.Context;
import android.net.Uri;
import android.util.AtomicFile;
import android.util.Base64;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;

import org.json.JSONObject;

import java.io.*;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Iterator;
import java.util.Map;

/** Network-first snapshot of the web UI, isolated by local relay port. */
final class FrontendShell {
    private static final int LIMIT = 6 * 1024 * 1024;
    private final File directory;
    private final Object stableNavigation = new Object();
    private final Object devNavigation = new Object();
    private final Map<Integer, Map<String, byte[]>> pages = new HashMap<>();
    private final Map<Integer, Boolean> offline = new HashMap<>();

    FrontendShell(Context context) { directory = context.getFilesDir(); }

    synchronized boolean needsInitialPage(int port) {
        return Boolean.TRUE.equals(offline.get(port)) && pages.get(port).isEmpty();
    }

    WebResourceResponse intercept(WebResourceRequest request) {
        Uri uri = request.getUrl();
        int port = uri.getPort();
        String path = uri.getPath();
        if (!"GET".equals(request.getMethod()) || !"http".equals(uri.getScheme()) || !"127.0.0.1".equals(uri.getHost())
                || (port != ZTProxy.localPort(MainActivity.PORT_STABLE) && port != ZTProxy.localPort(MainActivity.PORT_DEV))
                || path == null || path.startsWith("/api/") || path.equals("/ws")) return null;
        if (request.isForMainFrame() && (path.equals("/") || path.equals("/index.html"))) {
            Object lock = port == ZTProxy.localPort(MainActivity.PORT_STABLE) ? stableNavigation : devNavigation;
            synchronized (lock) { return navigate(port); }
        }
        synchronized (this) {
            Map<String, byte[]> files = pages.get(port);
            byte[] data = files == null ? null : files.get(path);
            return data == null ? null : response(path, data);
        }
    }

    private WebResourceResponse navigate(int port) {
        AtomicFile cache = new AtomicFile(new File(directory, "frontend-" + port + ".json"));
        Map<String, byte[]> files;
        boolean cached = false;
        try {
            byte[] payload = download(port);
            if (payload == null) {
                // Older servers can serve the live page directly until the snapshot endpoint is deployed.
                synchronized (this) { pages.remove(port); offline.remove(port); }
                return null;
            }
            files = decode(payload);
            try { save(cache, payload); } catch (IOException ignored) { /* online UI still usable */ }
        } catch (Exception e) {
            cached = true;
            try (InputStream in = cache.openRead()) { files = decode(read(in)); }
            catch (Exception missing) { files = new HashMap<>(); }
        }
        synchronized (this) {
            pages.put(port, files);
            offline.put(port, cached);
        }
        byte[] page = files.get("/index.html");
        if (page == null) return response("/index.html", ("<!doctype html><meta charset=utf-8>"
                + "<meta name=viewport content='width=device-width,initial-scale=1'>"
                + "<body style='background:#111;color:white;font:16px system-ui;text-align:center;padding-top:24vh'>"
                + "<h2>暂时无法连接电脑</h2><p>首次打开需要联网。</p>"
                + "<button onclick='location.reload()'>重试</button>").getBytes(StandardCharsets.UTF_8));
        if (cached) {
            String html = new String(page, StandardCharsets.UTF_8);
            String notice = "<div style='position:fixed;top:0;left:0;right:0;z-index:9999;background:#664700;color:white;text-align:center;font:13px system-ui;padding:4px' role='status'>离线 · 上次保存的页面 <button onclick='location.reload()'>重试</button></div>";
            int close = html.lastIndexOf("</body>");
            page = (close < 0 ? html + notice : html.substring(0, close) + notice + html.substring(close)).getBytes(StandardCharsets.UTF_8);
        }
        return response("/index.html", page);
    }

    private static byte[] download(int port) throws IOException {
        URL url = new URL("http://127.0.0.1:" + port + "/api/android-shell?token=" + Uri.encode(MainActivity.TOKEN));
        HttpURLConnection connection = (HttpURLConnection) url.openConnection(java.net.Proxy.NO_PROXY);
        connection.setConnectTimeout(1800);
        connection.setReadTimeout(3500);
        connection.setInstanceFollowRedirects(false);
        connection.setUseCaches(false);
        try {
            int status = connection.getResponseCode();
            if (status == 404) return null;
            if (status != 200) throw new IOException("Frontend unavailable");
            try (InputStream in = connection.getInputStream()) { return read(in); }
        } finally { connection.disconnect(); }
    }

    private static byte[] read(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        while ((n = in.read(buf)) != -1) {
            if (out.size() + n > LIMIT) throw new IOException("Frontend too large");
            out.write(buf, 0, n);
        }
        return out.toByteArray();
    }

    private static Map<String, byte[]> decode(byte[] data) throws Exception {
        JSONObject json = new JSONObject(new String(data, StandardCharsets.UTF_8)).getJSONObject("files");
        Map<String, byte[]> files = new HashMap<>();
        for (Iterator<String> i = json.keys(); i.hasNext();) {
            String key = i.next();
            files.put(key, Base64.decode(json.getString(key), Base64.DEFAULT));
        }
        for (String key : new String[]{"/index.html", "/app.js", "/styles.css"}) {
            if (!files.containsKey(key) || files.get(key).length == 0) throw new IOException("Incomplete frontend");
        }
        return files;
    }

    private static void save(AtomicFile file, byte[] data) throws IOException {
        FileOutputStream out = file.startWrite();
        try { out.write(data); file.finishWrite(out); }
        catch (IOException e) { file.failWrite(out); throw e; }
    }

    private static WebResourceResponse response(String path, byte[] data) {
        String mime = path.endsWith(".html") ? "text/html" : path.endsWith(".js") ? "application/javascript" :
                path.endsWith(".css") ? "text/css" : path.endsWith(".svg") ? "image/svg+xml" :
                path.endsWith(".png") ? "image/png" : path.endsWith(".webp") ? "image/webp" :
                path.endsWith(".ico") ? "image/x-icon" : path.endsWith(".woff2") ? "font/woff2" : "application/manifest+json";
        Map<String, String> headers = new HashMap<>();
        headers.put("Cache-Control", "no-store");
        return new WebResourceResponse(mime, mime.startsWith("image/") || mime.startsWith("font/") ? null : "UTF-8",
                200, "OK", headers, new ByteArrayInputStream(data));
    }
}
