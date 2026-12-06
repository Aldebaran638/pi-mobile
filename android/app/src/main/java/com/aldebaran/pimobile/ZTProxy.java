package com.aldebaran.pimobile;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.os.SystemClock;
import android.util.Log;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.util.Collections;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import java.util.function.Consumer;

/** Listens on Android loopback and relays only to the two π Mobile ZeroTier endpoints. */
final class ZTProxy implements AutoCloseable {
    private static final String TAG = "ZTProxy";
    private static final long NETWORK = Long.parseUnsignedLong("a581878f7d0c9575", 16);
    // Moon 节点(阿里云 120.77.233.172), 帮助客户端发现对端并打洞。
    private static final long MOON = Long.parseUnsignedLong("bddf82cd57", 16);
    private static final int LOCAL_PORT_OFFSET = 10000;
    private static final int BUFFER_SIZE = 16384;
    private static final int READ_TIMEOUT = -2;
    private static final ExecutorService CONTROLLER = Executors.newSingleThreadExecutor();
    private static boolean nodeStarted;

    private final File directory;
    private final ConnectivityManager connectivity;
    private final CountDownLatch stopped = new CountDownLatch(1);
    private final ExecutorService relay = Executors.newCachedThreadPool();
    private final Set<Socket> clients = Collections.newSetFromMap(new ConcurrentHashMap<>());
    private final Semaphore connectionSlots = new Semaphore(24);
    private volatile ServerSocket stable;
    private volatile ServerSocket dev;

    ZTProxy(Context context) {
        System.loadLibrary("pimobile_zt");
        directory = context.getFilesDir();
        connectivity = context.getSystemService(ConnectivityManager.class);
    }

    static int localPort(int remotePort) {
        return remotePort + LOCAL_PORT_OFFSET;
    }

    void start(int port, Runnable onReady, Consumer<String> onError) {
        CONTROLLER.execute(() -> run(port, onReady, onError));
    }

    private void run(int port, Runnable onReady, Consumer<String> onError) {
        boolean joined = false;
        boolean bound = false;
        try {
            if (isClosed()) return;
            bound = bindUnderlyingNetwork();
            if (!nodeStarted) {
                File store = new File(directory, "zt-sockets");
                if (!store.isDirectory() && !store.mkdirs()) throw new IOException("创建 ZeroTier 数据目录失败");
                migrateIdentity(store);
                check(startNode(store.getPath()), "启动 ZeroTier");
                nodeStarted = true;
            }
            long deadline = SystemClock.elapsedRealtime() + 45000;
            while (!online() && !isClosed() && SystemClock.elapsedRealtime() < deadline) pause();
            if (isClosed()) return;
            if (!online()) throw new IOException("ZeroTier 节点上线超时");
            Log.i(TAG, "ZeroTier node " + Long.toHexString(nodeId()));
            // 先注册 moon(阿里云中转节点), 再入网; 幂等, 失败不阻断入网。
            int orbitResult = orbit(MOON, MOON);
            if (orbitResult != 0) Log.w(TAG, "moon 注册失败(继续入网): " + orbitResult);
            check(join(NETWORK), "加入 ZeroTier 网络");
            joined = true;
            while (!isClosed() && SystemClock.elapsedRealtime() < deadline) {
                if (ready(NETWORK)) {
                    int probe = connect(MainActivity.HOST, port);
                    if (probe < 0 && !isClosed()) {
                        int alternate = port == MainActivity.PORT_STABLE ? MainActivity.PORT_DEV : MainActivity.PORT_STABLE;
                        probe = connect(MainActivity.HOST, alternate);
                    }
                    if (probe >= 0) {
                        closeSocket(probe);
                        if (isClosed()) return;
                        stable = listen(MainActivity.PORT_STABLE);
                        dev = listen(MainActivity.PORT_DEV);
                        relay.execute(() -> accept(stable, MainActivity.PORT_STABLE));
                        relay.execute(() -> accept(dev, MainActivity.PORT_DEV));
                        Log.i(TAG, "ZeroTier TCP ready on " + port);
                        onReady.run();
                        stopped.await();
                        return;
                    }
                }
                pause();
            }
            if (!isClosed()) {
                String node = Long.toHexString(nodeId());
                if (!ready(NETWORK)) {
                    throw new IOException("ZeroTier 网络配置超时（节点 " + node
                            + "，状态 " + networkStatus(NETWORK) + "）");
                }
                throw new IOException("连接 π Mobile 服务超时（ZeroTier 地址 " + address(NETWORK) + "）");
            }
        } catch (IOException | InterruptedException | RejectedExecutionException e) {
            if (!isClosed()) {
                Log.w(TAG, "ZeroTier relay", e);
                onError.accept(e.getMessage());
            }
        } finally {
            close();
            try {
                relay.awaitTermination(5, TimeUnit.SECONDS);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
            if (joined) leave(NETWORK);
            if (bound) connectivity.bindProcessToNetwork(null);
        }
    }

    static Network physicalNetwork(ConnectivityManager connectivity) {
        Network active = connectivity.getActiveNetwork();
        NetworkCapabilities current = connectivity.getNetworkCapabilities(active);
        if (current == null || !current.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) return active;
        Network preferred = null;
        int bestScore = -1;
        for (Network network : connectivity.getAllNetworks()) {
            NetworkCapabilities capabilities = connectivity.getNetworkCapabilities(network);
            if (capabilities == null || !capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                    || !capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_VPN)) continue;
            int score = capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED) ? 2 : 0;
            if (capabilities.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)
                    || capabilities.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)) score++;
            if (score > bestScore) {
                bestScore = score;
                preferred = network;
            }
        }
        return preferred;
    }

    private boolean bindUnderlyingNetwork() {
        Network preferred = physicalNetwork(connectivity);
        if (preferred == null || preferred.equals(connectivity.getActiveNetwork())) return false;
        try {
            return connectivity.bindProcessToNetwork(preferred);
        } catch (SecurityException e) {
            Log.w(TAG, "Underlying network unavailable", e);
            return false;
        }
    }

    private void migrateIdentity(File store) throws IOException {
        File target = new File(store, "identity.secret");
        if (target.exists()) return;
        File legacy = new File(directory, "zt-store/identity_secret");
        if (!legacy.exists()) return;
        File staged = new File(store, "identity.secret.tmp");
        try (InputStream input = new FileInputStream(legacy);
             OutputStream output = new FileOutputStream(staged)) {
            byte[] buffer = new byte[512];
            int count;
            while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count);
        }
        if (!staged.renameTo(target)) throw new IOException("迁移 ZeroTier 节点身份失败");
    }

    private static ServerSocket listen(int remotePort) throws IOException {
        ServerSocket socket = new ServerSocket();
        try {
            socket.setReuseAddress(true);
            socket.bind(new InetSocketAddress(InetAddress.getByName("127.0.0.1"), localPort(remotePort)));
            return socket;
        } catch (IOException e) {
            socket.close();
            throw e;
        }
    }

    private void accept(ServerSocket listener, int port) {
        while (!isClosed()) {
            try {
                Socket client = listener.accept();
                if (!connectionSlots.tryAcquire()) {
                    client.close();
                    continue;
                }
                clients.add(client);
                try {
                    relay.execute(() -> forward(client, port));
                } catch (RejectedExecutionException e) {
                    clients.remove(client);
                    connectionSlots.release();
                    client.close();
                }
            } catch (IOException e) {
                if (!isClosed()) Log.w(TAG, "Accept failed", e);
                return;
            }
        }
    }

    private void forward(Socket client, int port) {
        int fd = -1;
        Thread upstream = null;
        java.util.concurrent.atomic.AtomicLong uploadEndedAt = new java.util.concurrent.atomic.AtomicLong();
        try {
            if (isClosed()) return;
            fd = connect(MainActivity.HOST, port);
            if (fd < 0 || isClosed()) return;
            final int peer = fd;
            upstream = new Thread(() -> {
                try {
                    upload(client, peer);
                } finally {
                    uploadEndedAt.set(SystemClock.elapsedRealtime());
                }
            }, "pi-zt-upload");
            upstream.start();
            byte[] buffer = new byte[BUFFER_SIZE];
            OutputStream output = client.getOutputStream();
            while (!client.isClosed()) {
                int count = receive(fd, buffer);
                if (count == READ_TIMEOUT) {
                    long ended = uploadEndedAt.get();
                    if (ended != 0 && SystemClock.elapsedRealtime() - ended >= 15000) break;
                    continue;
                }
                if (count <= 0) break;
                output.write(buffer, 0, count);
            }
        } catch (IOException e) {
            if (!isClosed()) Log.d(TAG, "Connection closed", e);
        } finally {
            closeQuietly(client);
            if (fd >= 0) {
                if (upstream != null) {
                    try { upstream.join(); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
                }
                closeSocket(fd);
            }
            clients.remove(client);
            connectionSlots.release();
        }
    }

    private static void upload(Socket client, int fd) {
        try {
            InputStream input = client.getInputStream();
            byte[] buffer = new byte[BUFFER_SIZE];
            int count;
            while ((count = input.read(buffer)) != -1) {
                if (!send(fd, buffer, count)) {
                    closeQuietly(client);
                    return;
                }
            }
            shutdownOutput(fd);
        } catch (IOException ignored) {
            closeQuietly(client);
        }
    }

    private void pause() throws InterruptedException {
        stopped.await(250, TimeUnit.MILLISECONDS);
    }

    private boolean isClosed() {
        return stopped.getCount() == 0;
    }

    private static void check(int result, String action) throws IOException {
        if (result != 0) throw new IOException(action + "失败 (" + result + ")");
    }

    @Override
    public void close() {
        stopped.countDown();
        closeQuietly(stable);
        closeQuietly(dev);
        relay.shutdown();
        for (Socket client : clients) closeQuietly(client);
    }

    private static void closeQuietly(java.io.Closeable resource) {
        if (resource == null) return;
        try { resource.close(); } catch (IOException ignored) {}
    }

    private static native int startNode(String directory);
    private static native long nodeId();
    private static native boolean online();
    private static native int join(long network);
    private static native int orbit(long moon, long seed);
    private static native void leave(long network);
    private static native boolean ready(long network);
    private static native int networkStatus(long network);
    private static native String address(long network);
    private static native int connect(String host, int port);
    private static native int receive(int fd, byte[] buffer);
    private static native boolean send(int fd, byte[] buffer, int length);
    private static native void shutdownOutput(int fd);
    private static native void closeSocket(int fd);
}
