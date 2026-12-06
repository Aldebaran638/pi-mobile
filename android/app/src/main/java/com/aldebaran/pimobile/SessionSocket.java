package com.aldebaran.pimobile;

import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.webkit.WebView;

import org.java_websocket.client.WebSocketClient;
import org.java_websocket.handshake.ServerHandshake;
import org.java_websocket.drafts.Draft_6455;
import org.java_websocket.extensions.permessage_deflate.PerMessageDeflateExtension;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import java.net.URI;
import java.net.Proxy;
import java.util.ArrayDeque;

/** The foreground service owns the connection; WebView only consumes its ordered events. */
final class SessionSocket {
    private final Handler main = new Handler(Looper.getMainLooper());
    private final WebView page;
    private final ArrayDeque<Event> events = new ArrayDeque<>();
    private final Semaphore pendingMessages = new Semaphore(4);
    private final File spoolDirectory;
    private volatile WebSocketClient client;
    private Event reading;
    private long messageSequence;
    private static final class Event {
        String type;
        String data;
        String key;
        File file;
        InputStreamReader reader;
    }
    private volatile String id;
    private int port;
    private boolean delivering;
    private int reconnectDelay = 500;
    private volatile int epoch;
    private long received;
    private long applied;
    private long opened;
    private long lastReceived;
    private long lastApplied;
    private final Runnable reconnect = this::connect;

    SessionSocket(WebView page) {
        this.page = page;
        spoolDirectory = new File(page.getContext().getCacheDir(), "session-messages");
        spoolDirectory.mkdirs();
        File[] abandoned = spoolDirectory.listFiles();
        if (abandoned != null) for (File file : abandoned) file.delete();
    }

    void open(String nextId, int remotePort) {
        close();
        id = nextId;
        port = remotePort;
        reconnectDelay = 500;
        connect();
    }

    private void connect() {
        if (id == null || client != null) return;
        final int connectionEpoch = epoch;
        WebSocketClient next = new WebSocketClient(URI.create("ws://127.0.0.1:" + ZTProxy.localPort(port)
                + "/ws?history=paged&token=" + MainActivity.TOKEN),
                new Draft_6455(new PerMessageDeflateExtension())) {
            @Override public void onOpen(ServerHandshake handshake) {
                main.post(() -> {
                    if (client != this) return;
                    opened++;
                    reconnectDelay = 500;
                    emit("open", "");
                });
            }

            @Override public void onMessage(String text) {
                boolean reserved = false;
                File file = null;
                try {
                    while (client == this && epoch == connectionEpoch) {
                        if (pendingMessages.tryAcquire(250, TimeUnit.MILLISECONDS)) {
                            reserved = true;
                            break;
                        }
                    }
                    if (!reserved) return;
                    file = File.createTempFile("message-", ".json", spoolDirectory);
                    try (OutputStreamWriter writer = new OutputStreamWriter(
                            new FileOutputStream(file), StandardCharsets.UTF_8)) {
                        writer.write(text);
                    }
                    final File messageFile = file;
                    main.post(() -> {
                        if (epoch != connectionEpoch) {
                            messageFile.delete();
                            pendingMessages.release();
                            return;
                        }
                        received++;
                        lastReceived = SystemClock.elapsedRealtime();
                        Event event = new Event();
                        event.type = "message-file";
                        event.key = Long.toString(++messageSequence);
                        event.data = event.key;
                        event.file = messageFile;
                        events.addLast(event);
                        deliver();
                    });
                } catch (IOException | InterruptedException error) {
                    if (file != null) file.delete();
                    if (reserved) pendingMessages.release();
                    android.util.Log.e("SessionSocket", "Cannot spool session message", error);
                    closeConnection(1011, "Cannot store incoming message");
                }
            }

            @Override public void onClose(int code, String reason, boolean remote) {
                main.post(() -> {
                    if (client != this) return;
                    client = null;
                    emit("close", Integer.toString(code));
                    if (code != 4401) {
                        main.postDelayed(reconnect, reconnectDelay);
                        reconnectDelay = Math.min(8000, reconnectDelay * 2);
                    }
                });
            }

            @Override public void onError(Exception error) {
                android.util.Log.d("SessionSocket", "Connection error", error);
            }
        };
        next.addHeader("X-Pi-Mobile-Transport", "android-service");
        next.setProxy(Proxy.NO_PROXY);
        next.setTcpNoDelay(true);
        next.setConnectionLostTimeout(180);
        client = next;
        next.connect();
        main.postDelayed(() -> {
            if (epoch == connectionEpoch && client == next && !next.isOpen()) {
                next.closeConnection(1006, "Connection timeout");
            }
        }, 12000);
    }

    void send(String socketId, String text) {
        if (socketId.equals(id) && client != null && client.isOpen()) client.send(text);
    }

    void close(String socketId) {
        if (socketId.equals(id)) close();
    }

    private void emit(String type, String data) {
        Event event = new Event();
        event.type = type;
        event.data = data;
        events.addLast(event);
        deliver();
    }

    synchronized String readChunk(String socketId, String messageKey) {
        if (!socketId.equals(id) || reading == null || !messageKey.equals(reading.key)) return "";
        try {
            if (reading.reader == null) {
                reading.reader = new InputStreamReader(new FileInputStream(reading.file), StandardCharsets.UTF_8);
            }
            char[] chunk = new char[32768];
            int count = reading.reader.read(chunk);
            return count < 0 ? "" : new String(chunk, 0, count);
        } catch (IOException error) {
            throw new IllegalStateException("Cannot read session message", error);
        }
    }

    private synchronized void release(Event event) {
        if (reading == event) reading = null;
        if (event.reader != null) {
            try { event.reader.close(); } catch (IOException ignored) {}
            event.reader = null;
        }
        if (event.file != null) {
            event.file.delete();
            pendingMessages.release();
            event.file = null;
        }
    }

    private void deliver() {
        if (delivering || events.isEmpty()) return;
        delivering = true;
        int deliveryEpoch = epoch;
        Event event = events.peekFirst();
        synchronized (this) {
            if (event.reader != null) {
                try { event.reader.close(); } catch (IOException ignored) {}
                event.reader = null;
            }
            reading = event.file == null ? null : event;
        }
        String script = "(typeof window.__piSocketEvent === 'function' && window.__piSocketEvent("
                + JSONObject.quote(id) + "," + JSONObject.quote(event.type) + "," + JSONObject.quote(event.data) + "))";
        page.evaluateJavascript(script, result -> {
            if (deliveryEpoch != epoch) return;
            delivering = false;
            if ("true".equals(result)) {
                events.removeFirst();
                release(event);
                applied++;
                lastApplied = SystemClock.elapsedRealtime();
                deliver();
            } else {
                main.postDelayed(this::deliver, 250);
            }
        });
    }

    String diagnostics() {
        return "socketPort=" + port + " socketOpen=" + (client != null && client.isOpen())
                + " connectionsOpened=" + opened + " framesReceived=" + received + " eventsApplied=" + applied
                + " queued=" + events.size() + " lastReceived=" + lastReceived + " lastApplied=" + lastApplied;
    }

    void close() {
        epoch++;
        main.removeCallbacks(reconnect);
        if (client != null) client.closeConnection(1000, "Page connection replaced");
        client = null;
        id = null;
        delivering = false;
        while (!events.isEmpty()) release(events.removeFirst());
    }
}
