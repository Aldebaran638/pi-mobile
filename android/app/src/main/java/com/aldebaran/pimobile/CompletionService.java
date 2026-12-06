package com.aldebaran.pimobile;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.ComponentName;
import android.content.Intent;
import android.content.ServiceConnection;
import android.net.ConnectivityManager;
import android.net.LinkProperties;
import android.net.Network;
import android.os.Binder;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.Message;
import android.os.Messenger;
import android.os.RemoteException;
import android.os.SystemClock;
import android.webkit.WebView;
import android.view.ViewGroup;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.Proxy;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Objects;
import java.util.function.Consumer;

public final class CompletionService extends Service {
    private static final String CONNECTION_CHANNEL = "pi-mobile-connection";
    private static final String COMPLETION_CHANNEL = "pi-mobile-completions";
    private static final int CONNECTION_NOTIFICATION = 1;
    private static WebView retainedPage;
    private SessionSocket sessionSocket;
    private static CompletionService instance;
    private volatile String pageDiagnostics = "not sampled";

    static final class SocketBridge {
        @android.webkit.JavascriptInterface
        public void open(String id, int localPort) {
            CompletionService service = instance;
            int port = localPort - 10000;
            if (service == null || (port != MainActivity.PORT_STABLE && port != MainActivity.PORT_DEV)) return;
            service.main.post(() -> {
                if (instance != service) return;
                if (service.sessionSocket == null) service.sessionSocket = new SessionSocket(retainedPage);
                service.sessionSocket.open(id, port);
            });
        }

        @android.webkit.JavascriptInterface
        public void send(String id, String data) {
            CompletionService service = instance;
            if (service != null) service.main.post(() -> {
                if (service.sessionSocket != null) service.sessionSocket.send(id, data);
            });
        }

        @android.webkit.JavascriptInterface
        public String readChunk(String id, String messageKey) {
            CompletionService service = instance;
            return service == null || service.sessionSocket == null ? ""
                    : service.sessionSocket.readChunk(id, messageKey);
        }

        @android.webkit.JavascriptInterface
        public void close(String id) {
            CompletionService service = instance;
            if (service != null) service.main.post(() -> {
                if (service.sessionSocket != null) service.sessionSocket.close(id);
            });
        }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        instance = this;
    }

    @Override
    protected void dump(java.io.FileDescriptor fd, java.io.PrintWriter writer, String[] args) {
        main.post(() -> {
            if (retainedPage != null) retainedPage.evaluateJavascript(
                    "JSON.stringify({ready:document.readyState,screens:Array.from(document.querySelectorAll('.screen:not(.hidden)')).map(e=>e.id),"
                    + "bodyChildren:document.body?document.body.children.length:0,native:!!window.PiSessionSocket,"
                    + "script:document.querySelector('script[src*=app]')?.getAttribute('src')})",
                    result -> pageDiagnostics = result);
        });
        writer.println("page=" + pageDiagnostics);
        writer.println(sessionSocket == null ? "sessionSocket=none" : sessionSocket.diagnostics());
    }

    static WebView page(android.content.Context context) {
        if (retainedPage == null) {
            retainedPage = new WebView(context.getApplicationContext());
            retainedPage.setBackgroundColor(android.graphics.Color.BLACK);
            retainedPage.addJavascriptInterface(new SocketBridge(), "PiSessionSocket");
        }
        if (retainedPage.getParent() instanceof ViewGroup) {
            ((ViewGroup) retainedPage.getParent()).removeView(retainedPage);
        }
        return retainedPage;
    }
    private final Handler main = new Handler(Looper.getMainLooper());
    private static final int HEALTH_INTERVAL_MS = 6000;
    private final Runnable healthTimer = () -> requestHealthCheck(false);
    private final Messenger replies = new Messenger(new Handler(Looper.getMainLooper(), this::relayReply));
    private Messenger relay;
    private boolean bound;
    private boolean resetting;
    private boolean probing;
    private boolean manualProbe;
    private int generation;
    private int healthFailures;
    private int startupFailures;
    private volatile long stableReceived;
    private volatile long devReceived;
    private boolean portRecoveryAttempted;
    private String route;
    private final ServiceConnection relayConnection = new ServiceConnection() {
        @Override public void onServiceConnected(ComponentName name, IBinder binder) {
            if (!bound || resetting) return;
            relay = new Messenger(binder);
            Message request = Message.obtain(null, RelayService.START, connectingPort, 0);
            request.replyTo = replies;
            try {
                relay.send(request);
            } catch (RemoteException e) {
                rebindRelay();
            }
        }

        @Override public void onServiceDisconnected(ComponentName name) {
            if (bound) rebindRelay();
        }

        @Override public void onBindingDied(ComponentName name) {
            if (bound) rebindRelay();
        }
    };
    private Thread stableStream;
    private Thread devStream;
    private boolean ready;
    private int connectingPort;
    private String visibleSession = "";
    private int visiblePort;
    private Runnable onReady;
    private Consumer<String> onError;

    final class LocalBinder extends Binder {
        CompletionService service() { return CompletionService.this; }
    }

    @Override
    public IBinder onBind(Intent intent) {
        return new LocalBinder();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (Build.VERSION.SDK_INT >= 26) {
            manager.createNotificationChannel(new NotificationChannel(CONNECTION_CHANNEL,
                    "连接状态", NotificationManager.IMPORTANCE_LOW));
            manager.createNotificationChannel(new NotificationChannel(COMPLETION_CHANNEL,
                    "回合完成", NotificationManager.IMPORTANCE_DEFAULT));
        }
        startForeground(CONNECTION_NOTIFICATION, notification(CONNECTION_CHANNEL)
                .setContentTitle("π Mobile").setContentText("正在监听回合完成通知")
                .setOngoing(true).setContentIntent(openApp()).build());
        if (!bound && !resetting) {
            connectingPort = getSharedPreferences(MainActivity.PREF, MODE_PRIVATE)
                    .getInt(MainActivity.KEY_PORT, MainActivity.PORT_STABLE);
            bindRelay();
        }
        return START_STICKY;
    }

    void connect(int port, Runnable readyCallback, Consumer<String> errorCallback) {
        onReady = readyCallback;
        onError = errorCallback;
        boolean changedPort = port != connectingPort;
        connectingPort = port;
        if (changedPort) {
            portRecoveryAttempted = false;
            healthFailures = 0;
        }
        if (!bound && !resetting) bindRelay();
        else if (ready && changedPort) requestHealthCheck(false);
    }

    private void bindRelay() {
        if (bound) return;
        bound = bindService(new Intent(this, RelayService.class), relayConnection, BIND_AUTO_CREATE);
        if (!bound && onError != null) onError.accept("无法启动内嵌 ZeroTier");
    }

    private boolean relayReply(Message reply) {
        if (!bound || resetting) return true;
        if (reply.what == RelayService.READY) {
            ready = true;
            route = routeKey();
            stableStream = startStream(MainActivity.PORT_STABLE, generation);
            devStream = startStream(MainActivity.PORT_DEV, generation);
            requestHealthCheck(false);
        } else if (reply.what == RelayService.FAILED) {
            startupFailures++;
            if (startupFailures == 1 && onError != null) {
                onError.accept(reply.getData().getString("error", "无法连接 π Mobile"));
            }
            resetRelay();
        }
        return true;
    }

    private void resetRelay() {
        if (resetting) return;
        resetting = true;
        stopTraffic();
        if (relay != null) {
            try {
                relay.send(Message.obtain(null, RelayService.RESET));
                main.postDelayed(() -> {
                    if (resetting && bound) rebindRelay();
                }, 2000);
                return;
            } catch (RemoteException ignored) {}
        }
        rebindRelay();
    }

    private void rebindRelay() {
        stopTraffic();
        unbindRelay();
        resetting = true;
        main.postDelayed(() -> {
            resetting = false;
            bindRelay();
        }, Math.min(8000, 350L * (1L << Math.min(startupFailures, 5))));
    }

    private String routeKey() {
        ConnectivityManager manager = getSystemService(ConnectivityManager.class);
        Network network = ZTProxy.physicalNetwork(manager);
        if (network == null) return null;
        LinkProperties link = manager.getLinkProperties(network);
        return network + "/" + (link == null ? "" : link.getLinkAddresses().toString());
    }

    void requestHealthCheck(boolean manual) {
        manualProbe |= manual;
        if (!ready || probing) return;
        main.removeCallbacks(healthTimer);
        probing = true;
        int probeGeneration = generation;
        int port = connectingPort;
        String currentRoute = routeKey();
        if (currentRoute != null && !Objects.equals(currentRoute, route)) {
            android.util.Log.i("PiNetwork", "Network route changed from " + route + " to " + currentRoute);
            resetRelay();
            return;
        }
        new Thread(() -> {
            boolean currentOk = probeHttp(port);
            boolean reachable = currentOk || probeHttp(port == MainActivity.PORT_STABLE
                    ? MainActivity.PORT_DEV : MainActivity.PORT_STABLE);
            main.post(() -> {
                if (!ready || generation != probeGeneration) return;
                probing = false;
                if (port != connectingPort) {
                    requestHealthCheck(false);
                    return;
                }
                boolean repair = manualProbe;
                manualProbe = false;
                healthFailures = currentOk ? 0 : healthFailures + 1;
                if (currentOk) portRecoveryAttempted = false;
                long received = port == MainActivity.PORT_STABLE ? stableReceived : devReceived;
                boolean liveStream = received != 0 && SystemClock.elapsedRealtime() - received < 35000;
                boolean firstPortRecovery = !currentOk && !liveStream && !portRecoveryAttempted && healthFailures >= 2;
                if (firstPortRecovery || (!reachable && !liveStream && healthFailures >= 2) || (repair && !currentOk)) {
                    android.util.Log.i("PiNetwork", "Reset after HTTP probe: port=" + port + " failures=" + healthFailures
                            + " reachable=" + reachable + " manual=" + repair);
                    portRecoveryAttempted = true;
                    resetRelay();
                    return;
                }
                if (reachable) startupFailures = 0;
                if (currentOk && onReady != null) onReady.run();
                main.postDelayed(healthTimer, HEALTH_INTERVAL_MS);
            });
        }, "pi-relay-health").start();
    }

    private static boolean probeHttp(int port) {
        HttpURLConnection connection = null;
        try {
            URL url = new URL("http://127.0.0.1:" + ZTProxy.localPort(port) + "/manifest.webmanifest");
            connection = (HttpURLConnection) url.openConnection(Proxy.NO_PROXY);
            connection.setConnectTimeout(3500);
            connection.setReadTimeout(4500);
            connection.setUseCaches(false);
            connection.setInstanceFollowRedirects(false);
            connection.setRequestProperty("Connection", "close");
            if (connection.getResponseCode() != 200) return false;
            try (java.io.InputStream input = connection.getInputStream()) {
                return input.read() >= 0;
            }
        } catch (java.io.IOException e) {
            return false;
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    void detach() {
        onReady = null;
        onError = null;
        viewing(0, "");
    }

    void viewing(int port, String session) {
        visiblePort = port;
        visibleSession = session;
    }

    private Thread startStream(int port, int streamGeneration) {
        Thread thread = new Thread(() -> watch(port, streamGeneration), "pi-completions-" + port);
        thread.start();
        return thread;
    }

    private void watch(int port, int streamGeneration) {
        while (!Thread.currentThread().isInterrupted()) {
            HttpURLConnection connection = null;
            try {
                URL url = new URL("http://127.0.0.1:" + ZTProxy.localPort(port) + "/api/completions");
                connection = (HttpURLConnection) url.openConnection(Proxy.NO_PROXY);
                connection.setRequestProperty("Authorization", "Bearer " + MainActivity.TOKEN);
                connection.setInstanceFollowRedirects(false);
                connection.setConnectTimeout(8000);
                connection.setReadTimeout(25000);
                try (BufferedReader reader = new BufferedReader(new InputStreamReader(
                        connection.getInputStream(), StandardCharsets.UTF_8))) {
                    long startedAt = new JSONObject(reader.readLine()).getLong("connectedAt");
                    long startedElapsed = SystemClock.elapsedRealtime();
                    String line;
                    while (!Thread.currentThread().isInterrupted() && (line = reader.readLine()) != null) {
                        if (port == MainActivity.PORT_STABLE) stableReceived = SystemClock.elapsedRealtime();
                        else devReceived = SystemClock.elapsedRealtime();
                        if (line.isEmpty()) continue;
                        JSONObject event = new JSONObject(line);
                        long elapsedAtEvent = startedElapsed + event.getLong("at") - startedAt;
                        String session = event.getString("sessionFile");
                        String title = event.getString("title");
                        main.post(() -> {
                            if (ready && generation == streamGeneration && SystemClock.elapsedRealtime() - elapsedAtEvent <= 30000) {
                                completed(port, session, title);
                            }
                        });
                    }
                }
            } catch (Exception e) {
                if (!Thread.currentThread().isInterrupted()) android.util.Log.d("CompletionService", "Completion stream disconnected", e);
            } finally {
                if (connection != null) connection.disconnect();
            }
            try {
                Thread.sleep(2000);
            } catch (InterruptedException e) {
                return;
            }
        }
    }

    private void completed(int port, String session, String title) {
        if (visiblePort == port && visibleSession.equals(session)) return;
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (!manager.areNotificationsEnabled()) return;
        Notification notice = notification(COMPLETION_CHANNEL)
                .setContentTitle("回合已完成").setContentText(title)
                .setStyle(new Notification.BigTextStyle().bigText(title))
                .setVisibility(Notification.VISIBILITY_PRIVATE)
                .setContentIntent(openApp()).setAutoCancel(true).build();
        manager.notify(port + ":" + session, 2, notice);
    }

    private Notification.Builder notification(String channel) {
        Notification.Builder builder = Build.VERSION.SDK_INT >= 26
                ? new Notification.Builder(this, channel) : new Notification.Builder(this);
        return builder.setSmallIcon(android.R.drawable.ic_dialog_info)
                .setPriority(channel.equals(CONNECTION_CHANNEL) ? Notification.PRIORITY_LOW : Notification.PRIORITY_DEFAULT);
    }

    private PendingIntent openApp() {
        Intent intent = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(this, 0, intent, PendingIntent.FLAG_IMMUTABLE);
    }

    private void stopTraffic() {
        ready = false;
        probing = false;
        manualProbe = false;
        healthFailures = 0;
        generation++;
        stableReceived = 0;
        devReceived = 0;
        main.removeCallbacks(healthTimer);
        if (stableStream != null) stableStream.interrupt();
        if (devStream != null) devStream.interrupt();
        stableStream = null;
        devStream = null;
    }

    private void unbindRelay() {
        relay = null;
        if (bound) unbindService(relayConnection);
        bound = false;
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        viewing(0, "");
    }

    @Override
    public void onDestroy() {
        stopTraffic();
        unbindRelay();
        instance = null;
        if (sessionSocket != null) sessionSocket.close();
        main.removeCallbacksAndMessages(null);
        if (retainedPage != null) {
            if (retainedPage.getParent() instanceof ViewGroup) {
                ((ViewGroup) retainedPage.getParent()).removeView(retainedPage);
            }
            retainedPage.destroy();
            retainedPage = null;
        }
        super.onDestroy();
    }
}
