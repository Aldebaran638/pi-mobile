#include <jni.h>
#include <stdbool.h>
#include "ZeroTierSockets.h"

#define JNI_METHOD(name) Java_com_aldebaran_pimobile_ZTProxy_##name

JNIEXPORT jint JNICALL JNI_METHOD(startNode)(JNIEnv *env, jclass cls, jstring directory) {
    const char *path = (*env)->GetStringUTFChars(env, directory, NULL);
    if (!path) return ZTS_ERR_ARG;
    int result = zts_init_from_storage(path);
    (*env)->ReleaseStringUTFChars(env, directory, path);
    if (result == ZTS_ERR_OK) result = zts_init_allow_port_mapping(0);
    if (result == ZTS_ERR_OK) result = zts_node_start();
    return result;
}

JNIEXPORT jlong JNICALL JNI_METHOD(nodeId)(JNIEnv *env, jclass cls) {
    return (jlong)zts_node_get_id();
}

JNIEXPORT jboolean JNICALL JNI_METHOD(online)(JNIEnv *env, jclass cls) {
    return zts_node_is_online() == 1;
}

JNIEXPORT jint JNICALL JNI_METHOD(join)(JNIEnv *env, jclass cls, jlong network) {
    return zts_net_join((uint64_t)network);
}

JNIEXPORT jint JNICALL JNI_METHOD(orbit)(JNIEnv *env, jclass cls, jlong moon, jlong seed) {
    return zts_moon_orbit((uint64_t)moon, (uint64_t)seed);
}

JNIEXPORT void JNICALL JNI_METHOD(leave)(JNIEnv *env, jclass cls, jlong network) {
    zts_net_leave((uint64_t)network);
}

JNIEXPORT jboolean JNICALL JNI_METHOD(ready)(JNIEnv *env, jclass cls, jlong network) {
    return zts_net_transport_is_ready((uint64_t)network) == 1;
}

JNIEXPORT jint JNICALL JNI_METHOD(networkStatus)(JNIEnv *env, jclass cls, jlong network) {
    return zts_net_get_status((uint64_t)network);
}

JNIEXPORT jstring JNICALL JNI_METHOD(address)(JNIEnv *env, jclass cls, jlong network) {
    char address[ZTS_IP_MAX_STR_LEN] = {0};
    zts_addr_get_str((uint64_t)network, ZTS_AF_INET, address, sizeof(address));
    return (*env)->NewStringUTF(env, address);
}

JNIEXPORT jint JNICALL JNI_METHOD(connect)(JNIEnv *env, jclass cls, jstring host, jint port) {
    const char *address = (*env)->GetStringUTFChars(env, host, NULL);
    if (!address) return ZTS_ERR_ARG;
    struct zts_sockaddr_storage storage = {0};
    struct zts_sockaddr *peer = (struct zts_sockaddr *)&storage;
    zts_socklen_t length = sizeof(storage);
    int result = zts_util_ipstr_to_saddr(address, (unsigned short)port, peer, &length);
    (*env)->ReleaseStringUTFChars(env, host, address);
    if (result != ZTS_ERR_OK) return result;

    int fd = zts_bsd_socket(ZTS_AF_INET, ZTS_SOCK_STREAM, ZTS_IPPROTO_TCP);
    if (fd < 0) return fd;
    if (zts_bsd_fcntl(fd, ZTS_F_SETFL, ZTS_O_NONBLOCK) < 0) goto error;
    if (zts_bsd_connect(fd, peer, length) < 0) {
        struct zts_pollfd writable = { .fd = fd, .events = ZTS_POLLOUT };
        if (zts_bsd_poll(&writable, 1, 3000) != 1) goto error;
        int pending_error = 0;
        zts_socklen_t error_size = sizeof(pending_error);
        if (zts_bsd_getsockopt(fd, ZTS_SOL_SOCKET, ZTS_SO_ERROR, &pending_error, &error_size) < 0
                || pending_error != 0) goto error;
    }
    const struct zts_timeval send_timeout = { .tv_sec = 4, .tv_usec = 0 };
    if (zts_bsd_setsockopt(fd, ZTS_SOL_SOCKET, ZTS_SO_SNDTIMEO, &send_timeout, sizeof(send_timeout)) == 0
            && zts_bsd_fcntl(fd, ZTS_F_SETFL, 0) == 0) return fd;

error:
    zts_bsd_close(fd);
    return ZTS_ERR_SOCKET;
}

JNIEXPORT jint JNICALL JNI_METHOD(receive)(JNIEnv *env, jclass cls, jint fd, jbyteArray dest) {
    struct zts_pollfd readable = { .fd = fd, .events = ZTS_POLLIN };
    int result = zts_bsd_poll(&readable, 1, 250);
    if (result <= 0) return result == 0 ? -2 : -1;
    jbyte buffer[16384];
    size_t capacity = (size_t)(*env)->GetArrayLength(env, dest);
    size_t length = capacity < sizeof(buffer) ? capacity : sizeof(buffer);
    ssize_t count = zts_bsd_recv(fd, buffer, length, 0);
    if (count > 0) (*env)->SetByteArrayRegion(env, dest, 0, (jsize)count, buffer);
    return (jint)count;
}

JNIEXPORT jboolean JNICALL JNI_METHOD(send)(JNIEnv *env, jclass cls, jint fd, jbyteArray source, jint length) {
    jbyte buffer[16384];
    if (length < 0 || (size_t)length > sizeof(buffer) || length > (*env)->GetArrayLength(env, source)) return false;
    (*env)->GetByteArrayRegion(env, source, 0, length, buffer);
    for (jint offset = 0; offset < length;) {
        ssize_t count = zts_bsd_send(fd, buffer + offset, (size_t)(length - offset), 0);
        if (count <= 0) return false;
        offset += (jint)count;
    }
    return true;
}

JNIEXPORT void JNICALL JNI_METHOD(shutdownOutput)(JNIEnv *env, jclass cls, jint fd) {
    zts_bsd_shutdown(fd, ZTS_SHUT_WR);
}

JNIEXPORT void JNICALL JNI_METHOD(closeSocket)(JNIEnv *env, jclass cls, jint fd) {
    zts_bsd_close(fd);
}
