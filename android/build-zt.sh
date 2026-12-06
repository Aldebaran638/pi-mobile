#!/usr/bin/env bash
# Build the userspace socket library from a libzt checkout with its submodules.
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ZTS_SOURCE="$(realpath "${1:?usage: build-zt.sh /path/to/libzt [build-directory]}")"
ZTS_BUILD="${2:-$ZTS_SOURCE/build-pimobile-android}"
NDK="${ANDROID_NDK_HOME:-$HOME/android-sdk/ndk/27.2.12479018}"
LLVM="$NDK/toolchains/llvm/prebuilt/linux-x86_64/bin"
DEST="$DIR/app/src/main/jniLibs/arm64-v8a"

cmake -S "$ZTS_SOURCE" -B "$ZTS_BUILD" \
  -DCMAKE_TOOLCHAIN_FILE="$NDK/build/cmake/android.toolchain.cmake" \
  -DANDROID_ABI=arm64-v8a -DANDROID_PLATFORM=24 -DANDROID_STL=c++_static \
  -DANDROID_SUPPORT_FLEXIBLE_PAGE_SIZES=ON \
  -DZTS_DISABLE_CENTRAL_API=ON -DZTS_NDK_ONLY=ON -DCMAKE_BUILD_TYPE=Release
cmake --build "$ZTS_BUILD" --target zt-shared --parallel "${ZTS_BUILD_JOBS:-6}"

"$LLVM/llvm-strip" --strip-unneeded -o "$DEST/libzt.so" "$ZTS_BUILD/lib/libzt.so"
"$LLVM/aarch64-linux-android24-clang" -O2 -Wall -Wextra -Wno-unused-parameter \
  -shared -fPIC -Wl,--no-undefined -Wl,-z,max-page-size=16384 \
  -I"$ZTS_SOURCE/include" "$DIR/zt-sockets.c" -L"$DEST" -lzt \
  -o "$DEST/libpimobile_zt.so"
