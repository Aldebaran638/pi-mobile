#!/usr/bin/env bash
# 手工构建 π Mobile APK(不依赖 Gradle/Kotlin)。
# 工具链: aapt2 + javac + d8 + zipalign + apksigner, 全在 home 目录(无 root)。
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"   # android/
JDK="$(cat $HOME/.jdk17path)"
export PATH="$JDK/bin:$PATH"   # d8/zipalign/apksigner 是脚本, 会调 PATH 里的 java
SDK="$HOME/android-sdk"
BT="$SDK/build-tools/34.0.0"
AAR="$SDK/platforms/android-34/android.jar"
SRC="$DIR/app/src/main"
WORK="$DIR/build"
rm -rf "$WORK"; mkdir -p "$WORK/compiled" "$WORK/rgen" "$WORK/classes" "$WORK/dex"

echo "==> [1/6] aapt2 compile (资源)"
"$BT/aapt2" compile --dir "$SRC/res" -o "$WORK/compiled/res.zip"

echo "==> [2/6] aapt2 link (manifest+资源 → base.apk, 生成 R.java)"
"$BT/aapt2" link -o "$WORK/base.apk" -I "$AAR" \
  --manifest "$SRC/AndroidManifest.xml" \
  --java "$WORK/rgen" \
  "$WORK/compiled/res.zip"

# Personal APKs authenticate with the paired server. Inject the token only
# into generated sources; do not echo it or put it on the command line.
mkdir -p "$WORK/private/com/aldebaran/pimobile"
python3 - "$WORK/private/com/aldebaran/pimobile/LocalBuildConfig.java" <<'PYCFG'
import json, os, pathlib, sys
value = os.environ.get("PI_MOBILE_TOKEN")
if not value:
    try:
        value = pathlib.Path.home().joinpath(".pi-mobile/token").read_text().strip()
    except OSError:
        sys.exit("Set PI_MOBILE_TOKEN or start the server once to generate ~/.pi-mobile/token")
if not value:
    sys.exit("The server token cannot be empty")
fd = os.open(sys.argv[1], os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
with os.fdopen(fd, "w", encoding="utf-8") as out:
    out.write("package com.aldebaran.pimobile;\nfinal class LocalBuildConfig { static final String TOKEN = " + json.dumps(value) + "; }\n")
PYCFG

echo "==> [3/6] javac (MainActivity + CompletionService + RelayService + ZTProxy + R.java → classes)"
"$JDK/bin/javac" -source 1.8 -target 1.8 -nowarn \
  -classpath "$AAR:$DIR/libs/*" -d "$WORK/classes" \
  "$WORK/rgen/com/aldebaran/pimobile/R.java" \
  "$WORK/private/com/aldebaran/pimobile/LocalBuildConfig.java" \
  "$SRC/java/com/aldebaran/pimobile/MainActivity.java" \
  "$SRC/java/com/aldebaran/pimobile/CompletionService.java" \
  "$SRC/java/com/aldebaran/pimobile/SessionSocket.java" \
  "$SRC/java/com/aldebaran/pimobile/RelayService.java" \
  "$SRC/java/com/aldebaran/pimobile/FrontendShell.java" \
  "$SRC/java/com/aldebaran/pimobile/ZTProxy.java"

echo "==> [4/6] d8 (classes → classes.dex)"
"$BT/d8" --lib "$AAR" --min-api 24 --output "$WORK/dex" \
  "$DIR/libs/Java-WebSocket-1.6.0.jar" "$DIR/libs/slf4j-api-2.0.6.jar" \
  $(find "$WORK/classes" -name '*.class')

echo "==> [5/6] 把 classes.dex + jniLibs 的 .so 塞进 APK (Python zipfile)"
python3 - "$WORK/base.apk" "$WORK/dex/classes.dex" "$SRC/jniLibs" <<'PY'
import zipfile, sys, shutil, os
apk, dex, jnilibs = sys.argv[1], sys.argv[2], sys.argv[3]
tmp = apk + ".tmp"
with zipfile.ZipFile(apk, 'r') as zin, zipfile.ZipFile(tmp, 'w', zipfile.ZIP_DEFLATED) as zout:
    for item in zin.infolist():
        zout.writestr(item, zin.read(item.filename))
    with open(dex, 'rb') as f:
        zout.writestr("classes.dex", f.read())
    for so in ("libzt.so", "libpimobile_zt.so"):
        path = os.path.join(jnilibs, "arm64-v8a", so)
        zout.write(path, "lib/arm64-v8a/" + so)
        print("  + lib/arm64-v8a/" + so)
shutil.move(tmp, apk)
print("  classes.dex 已注入")
PY

echo "==> [6/6] zipalign + apksigner 签名"
"$BT/zipalign" -f 4 "$WORK/base.apk" "$WORK/aligned.apk"
KS="$DIR/debug.keystore"
if [ ! -f "$KS" ]; then
  "$JDK/bin/keytool" -genkeypair -v -keystore "$KS" -storepass android -keypass android \
    -alias androiddebugkey -keyalg RSA -keysize 2048 -validity 10000 \
    -dname "CN=Android Debug,O=Android,C=US" 2>/dev/null
fi
"$BT/apksigner" sign --ks "$KS" --ks-pass pass:android --key-pass pass:android \
  --out "$DIR/pimobile.apk" "$WORK/aligned.apk"
"$BT/apksigner" verify --print-certs "$DIR/pimobile.apk" 2>&1 | head -3
echo ""
echo "✓ 构建完成: $DIR/pimobile.apk ($(stat -c%s "$DIR/pimobile.apk") bytes)"
