package com.aldebaran.pimobile;

import android.app.Service;
import android.content.Intent;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.Message;
import android.os.Messenger;
import android.os.Process;
import android.os.RemoteException;

/** Owns the native node in a process that can be recycled independently of the UI. */
public final class RelayService extends Service {
    static final int START = 1;
    static final int RESET = 2;
    static final int READY = 3;
    static final int FAILED = 4;

    private final Handler main = new Handler(Looper.getMainLooper());
    private final Messenger messenger = new Messenger(new Handler(Looper.getMainLooper(), this::receive));
    private ZTProxy proxy;

    @Override
    public IBinder onBind(Intent intent) {
        return messenger.getBinder();
    }

    private boolean receive(Message message) {
        if (message.what == RESET) {
            Process.killProcess(Process.myPid());
            return true;
        }
        if (message.what != START || message.replyTo == null) return false;
        if (proxy != null) return true;
        int port = message.arg1;
        Messenger reply = message.replyTo;
        try {
            proxy = new ZTProxy(this);
            proxy.start(port, () -> main.post(() -> send(reply, READY, null)),
                    error -> main.post(() -> send(reply, FAILED, error)));
        } catch (LinkageError error) {
            send(reply, FAILED, "无法加载内嵌 ZeroTier");
        }
        return true;
    }

    private void send(Messenger reply, int what, String error) {
        Message result = Message.obtain(null, what);
        if (error != null) result.getData().putString("error", error);
        try {
            reply.send(result);
        } catch (RemoteException ignored) {
            stopSelf();
        }
    }

    @Override
    public void onDestroy() {
        if (proxy != null) proxy.close();
        main.removeCallbacksAndMessages(null);
        super.onDestroy();
        // The libzt instance retains its transport and socket stack for the lifetime of this process.
        Process.killProcess(Process.myPid());
    }
}
