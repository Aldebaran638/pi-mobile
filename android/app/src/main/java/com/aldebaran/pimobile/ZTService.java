package com.aldebaran.pimobile;

import android.content.Intent;
import android.net.VpnService;
import android.os.ParcelFileDescriptor;
import android.util.Log;

import com.zerotier.sdk.DataStorePutListener;
import com.zerotier.sdk.Event;
import com.zerotier.sdk.EventListener;
import com.zerotier.sdk.Node;
import com.zerotier.sdk.ResultCode;
import com.zerotier.sdk.VirtualNetworkConfig;
import com.zerotier.sdk.VirtualNetworkStatus;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.Inet4Address;
import java.net.InetSocketAddress;
import java.nio.ByteBuffer;
import java.util.Arrays;
import java.util.concurrent.ConcurrentLinkedQueue;

/** Routes π Mobile traffic to the Windows host through the embedded ZeroTier node. */
public class ZTService extends VpnService {
    static final String ACTION_READY = "com.aldebaran.pimobile.ZT_ONLINE";
    static volatile boolean active;
    static volatile boolean ready;
    private static final String TAG = "ZTService";
    private static final long NWID = Long.parseUnsignedLong("a581878f7d0c9575", 16);
    // ZeroTier adapter on MainActivity.HOST.
    private static final long HOST_MAC = 0x766c23c87f0aL;
    private static final long BROADCAST_MAC = 0xffffffffffffL;
    private static final int IPV4 = 0x0800;
    private static final int ARP = 0x0806;

    private final ConcurrentLinkedQueue<Runnable> updates = new ConcurrentLinkedQueue<>();
    private final Object tunLock = new Object();
    private final ConcurrentLinkedQueue<byte[]> arpReplies = new ConcurrentLinkedQueue<>();
    private volatile boolean running = true;
    private ParcelFileDescriptor tun;
    private DatagramSocket wire;
    private Node node;
    private Thread frameReader, wireReader, background;
    private int localIp;
    private long localMac;
    private String lastStatus = "";
    private boolean online;

    private void log(String msg) {
        Log.i(TAG, msg);
        File directory = getExternalFilesDir(null);
        if (directory == null) directory = getFilesDir();
        try (java.io.FileWriter writer = new java.io.FileWriter(new File(directory, "zt.log"), true)) {
            writer.write(new java.util.Date() + "  " + msg + "\n");
        } catch (IOException ignored) {}
    }

    @Override
    public void onCreate() {
        super.onCreate();
        active = true;
        try {
            wire = new DatagramSocket();
            if (!protect(wire)) throw new IOException("Could not protect ZeroTier UDP socket");
            File store = new File(getFilesDir(), "zt-store");
            store.mkdirs();
            node = new Node(System.currentTimeMillis());
            ResultCode result = node.init(
                    (name, buffer) -> storeGet(store, name, buffer),
                    new DataStorePutListener() {
                        @Override public int onDataStorePut(String name, byte[] buffer, boolean secure) {
                            storePut(store, name, buffer);
                            return 0;
                        }
                        @Override public int onDelete(String name) {
                            storeDel(store, name);
                            return 0;
                        }
                    },
                    (socket, remote, data, ttl) -> {
                        try {
                            wire.send(new DatagramPacket(data, data.length, remote));
                            return 0;
                        } catch (IOException e) {
                            if (running) Log.w(TAG, "ZeroTier UDP send", e);
                            return -1;
                        }
                    },
                    new EventListener() {
                        @Override public void onEvent(Event event) {
                            log(event.toString());
                            if (event == Event.EVENT_ONLINE || event == Event.EVENT_OFFLINE) {
                                updates.add(() -> {
                                    online = event == Event.EVENT_ONLINE;
                                    updateReady();
                                });
                            }
                        }
                        @Override public void onTrace(String message) { Log.v(TAG, message); }
                    },
                    (network, source, destination, type, vlan, data) -> {
                        if (network == NWID) receiveFrame(source, (int) type, data);
                    },
                    (network, operation, config) -> {
                        if (network == NWID) updates.add(() -> configureTun(config));
                        return 0;
                    },
                    null);
            if (result != ResultCode.RESULT_OK) throw new IOException("Node init: " + result);
            log("ZeroTier node " + Long.toHexString(node.address()) + ", UDP " + wire.getLocalPort());
            wireReader = startThread("zt-wire", this::readWire);
            background = startThread("zt-background", this::runBackground);
            frameReader = startThread("zt-tun", this::readTun);
        } catch (Exception | LinkageError e) {
            log("启动失败: " + e);
            stopSelf();
        }
    }

    private void configureTun(VirtualNetworkConfig config) {
        if (!running) return;
        String status = config == null ? "DOWN" : config.getStatus().toString();
        if (!status.equals(lastStatus)) {
            log("网络配置: " + status);
            lastStatus = status;
        }
        if (config == null || config.getStatus() != VirtualNetworkStatus.NETWORK_STATUS_OK) {
            synchronized (tunLock) { closeTun(); }
            updateReady();
            return;
        }

        for (InetSocketAddress address : config.getAssignedAddresses()) {
            if (!(address.getAddress() instanceof Inet4Address)) continue;
            Inet4Address ipv4 = (Inet4Address) address.getAddress();
            int ip = ByteBuffer.wrap(ipv4.getAddress()).getInt();
            synchronized (tunLock) {
                if (tun != null && ip == localIp && config.getMac() == localMac) return;
            }
            ResultCode result = node.multicastSubscribe(NWID, BROADCAST_MAC, Integer.toUnsignedLong(ip));
            if (result != ResultCode.RESULT_OK) {
                log("ARP 订阅失败: " + result);
                return;
            }
            try {
                ParcelFileDescriptor next = new Builder()
                        .setSession("π Mobile ZeroTier")
                        .addAddress(ipv4, 32)
                        .addRoute(MainActivity.HOST, 32)
                        .addAllowedApplication(getPackageName())
                        .allowFamily(android.system.OsConstants.AF_INET6)
                        .setMtu(config.getMtu())
                        .setBlocking(false)
                        .establish();
                if (next == null) throw new IOException("VPN permission revoked");
                synchronized (tunLock) {
                    closeTun();
                    localIp = ip;
                    localMac = config.getMac();
                    tun = next;
                }
                log("隧道就绪: " + ipv4.getHostAddress());
                updateReady();
            } catch (Exception e) {
                log("创建隧道失败: " + e);
                stopSelf();
            }
            return;
        }
    }

    private void updateReady() {
        boolean wasReady = ready;
        ready = running && online && tun != null;
        if (!wasReady && ready) sendBroadcast(new Intent(ACTION_READY).setPackage(getPackageName()));
    }

    private void readWire() {
        byte[] buffer = new byte[65536];
        DatagramPacket packet = new DatagramPacket(buffer, buffer.length);
        while (running) {
            try {
                packet.setLength(buffer.length);
                wire.receive(packet);
                node.processWirePacket(System.currentTimeMillis(), -1,
                        (InetSocketAddress) packet.getSocketAddress(),
                        Arrays.copyOf(buffer, packet.getLength()), new long[1]);
            } catch (IOException e) {
                if (running) Log.w(TAG, "ZeroTier UDP receive", e);
            }
        }
    }

    private void runBackground() {
        ResultCode result = node.join(NWID);
        if (result != ResultCode.RESULT_OK) {
            log("加入网络失败: " + result);
            stopSelf();
            return;
        }
        long[] deadline = new long[1];
        while (running) {
            Runnable update;
            while ((update = updates.poll()) != null) update.run();
            node.processBackgroundTasks(System.currentTimeMillis(), deadline);
            if (!sleep(Math.max(20, Math.min(1000, deadline[0] - System.currentTimeMillis())))) return;
        }
    }

    private void readTun() {
        byte[] buffer = new byte[65536];
        while (running) {
            int length;
            long source;
            synchronized (tunLock) {
                length = tun == null ? 0 : NDK.read(tun.getFd(), buffer);
                source = localMac;
            }
            byte[] arp;
            while ((arp = arpReplies.poll()) != null) sendFrame(source, HOST_MAC, ARP, arp);
            if (length >= 20 && (buffer[0] & 0xf0) == 0x40) {
                sendFrame(source, HOST_MAC, IPV4, Arrays.copyOf(buffer, length));
            } else if (!sleep(10)) {
                return;
            }
        }
    }

    private void sendFrame(long source, long destination, int type, byte[] data) {
        node.processVirtualNetworkFrame(System.currentTimeMillis(), NWID,
                source, destination, type, 0, data, new long[1]);
    }

    private void receiveFrame(long source, int type, byte[] data) {
        synchronized (tunLock) {
            if (tun == null || source != HOST_MAC) return;
            if (type == IPV4 && data.length >= 20 && ByteBuffer.wrap(data).getInt(16) == localIp) {
                NDK.write(tun.getFd(), data);
            } else if (type == ARP && data.length == 28) {
                ByteBuffer request = ByteBuffer.wrap(data);
                if (request.getLong(0) != 0x0001080006040001L || request.getInt(24) != localIp) return;
                byte[] reply = new byte[28];
                ByteBuffer out = ByteBuffer.wrap(reply);
                out.putLong(0, 0x0001080006040002L);
                for (int i = 0; i < 6; i++) reply[8 + i] = (byte) (localMac >>> (40 - 8 * i));
                out.putInt(14, localIp);
                System.arraycopy(data, 8, reply, 18, 10);
                arpReplies.add(reply);
            }
        }
    }

    private static boolean sleep(long millis) {
        try {
            Thread.sleep(millis);
            return true;
        } catch (InterruptedException e) {
            return false;
        }
    }

    private static Thread startThread(String name, Runnable task) {
        Thread thread = new Thread(task, name);
        thread.setDaemon(true);
        thread.start();
        return thread;
    }

    private void closeTun() {
        if (tun == null) return;
        try { tun.close(); } catch (IOException ignored) {}
        tun = null;
    }

    @Override
    public void onRevoke() {
        stopSelf();
    }

    @Override
    public void onDestroy() {
        running = false;
        if (wire != null) wire.close();
        for (Thread thread : new Thread[]{frameReader, wireReader, background}) {
            if (thread == null) continue;
            thread.interrupt();
            try { thread.join(); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
        }
        synchronized (tunLock) { closeTun(); }
        if (node != null) node.close();
        ready = false;
        active = false;
        super.onDestroy();
    }

    // --- 持久化: DataStore 用文件存身份/配置 ---
    // onDataStoreGet: 读文件进 outBuffer, 返回读入字节数; 不存在返 -1
    private long storeGet(File dir, String name, byte[] outBuffer) {
        try {
            File f = new File(dir, sanitize(name));
            if (!f.exists()) return -1;
            try (FileInputStream fin = new FileInputStream(f)) {
                int n = fin.read(outBuffer, 0, outBuffer.length);
                return n < 0 ? -1 : n;
            }
        } catch (Exception e) { return -2; }
    }
    private void storePut(File dir, String name, byte[] value) {
        File file = new File(dir, sanitize(name));
        file.getParentFile().mkdirs();
        try (FileOutputStream f = new FileOutputStream(file)) { f.write(value); }
        catch (Exception e) { Log.w(TAG, "storePut", e); }
    }
    private void storeDel(File dir, String name) {
        try { new File(dir, sanitize(name)).delete(); } catch (Exception ignored) {}
    }
    private static String sanitize(String k) { return k.replaceAll("[^A-Za-z0-9_/-]", "_"); }

}
