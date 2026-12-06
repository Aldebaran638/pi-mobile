#include <jni.h>
#include <unistd.h>
#include <stddef.h>

// TUN fd 原始 read (返回读到字节数, 出错返回 0)
JNIEXPORT jint JNICALL Java_com_aldebaran_pimobile_NDK_read(JNIEnv *env, jclass cls, jint fd, jbyteArray buf) {
    jsize len = (*env)->GetArrayLength(env, buf);
    jbyte *data = (*env)->GetByteArrayElements(env, buf, 0);
    ssize_t n = read((int)fd, data, (size_t)len);
    (*env)->ReleaseByteArrayElements(env, buf, data, 0);
    return (jint)(n < 0 ? 0 : n);
}

// TUN fd 原始 write
JNIEXPORT void JNICALL Java_com_aldebaran_pimobile_NDK_write(JNIEnv *env, jclass cls, jint fd, jbyteArray buf) {
    jsize len = (*env)->GetArrayLength(env, buf);
    jbyte *data = (*env)->GetByteArrayElements(env, buf, 0);
    (void)write((int)fd, data, (size_t)len);
    (*env)->ReleaseByteArrayElements(env, buf, data, 0);
}
