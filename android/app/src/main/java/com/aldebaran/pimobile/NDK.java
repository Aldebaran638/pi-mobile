package com.aldebaran.pimobile;

/** TUN fd 的原始 read/write syscall (VpnService 的 TUN fd 不走 Java IO, 得 native 直接 syscall) */
public final class NDK {
    static { System.loadLibrary("pimobile"); }
    public static native int read(int fd, byte[] buf);
    public static native void write(int fd, byte[] buf);
}
