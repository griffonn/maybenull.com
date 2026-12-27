#!/usr/bin/env bash
# Builds the Monty wheel for Pyodide 0.29 that /liteparse/ loads, into public/liteparse/.
# Needs Linux, rustup and Python 3.13. Takes about 10 minutes.
#
# Monty 0.0.18 is the last release whose Python package runs the interpreter in-process.
# It needs Rust 1.95, newer than the nightly Pyodide 0.29 pins, so there's no prebuilt
# sysroot for it: the standard library is built here, with wasm exception handling.
set -euo pipefail
VERSION=0.0.18
TOOLCHAIN=nightly-2026-05-01
out="$(cd "$(dirname "$0")/../.." && pwd)/public/liteparse"
work="$(mktemp -d)"
cd "$work"

python3 -m venv venv
venv/bin/pip install -q pyodide-build==0.39.4 maturin
rustup toolchain install "$TOOLCHAIN" --profile minimal -c rust-src -t wasm32-unknown-emscripten
venv/bin/pyodide xbuildenv install 0.29.3
venv/bin/pyodide xbuildenv install-emscripten
emsdk="$(venv/bin/pyodide config get emsdk_dir)"
# shellcheck disable=SC1091
source "$emsdk/emsdk_env.sh"

url=$(python3 -c "import json,urllib.request as u;print([f['url'] for f in json.load(u.urlopen('https://pypi.org/pypi/pydantic-monty/$VERSION/json'))['urls'] if f['packagetype']=='sdist'][0])")
curl -sSfLo "pydantic_monty-$VERSION.tar.gz" "$url"
mkdir src && tar xzf "pydantic_monty-$VERSION.tar.gz" -C src

sysconfig="$(dirname "$(find "$emsdk/.." -name '_sysconfigdata*.py' | head -1)")"
export RUSTUP_TOOLCHAIN="$TOOLCHAIN"
# tokio_unstable: lets Tokio's threaded runtime compile for wasm. Only Monty's async
# API uses it, and the page never calls that.
export RUSTFLAGS="--cfg tokio_unstable -Z emscripten-wasm-eh -Z link-native-libraries=no \
  -C link-arg=-sSIDE_MODULE=2 -C link-arg=-sWASM_BIGINT -C link-arg=-fwasm-exceptions \
  -C link-arg=-sSUPPORT_LONGJMP -C relocation-model=pic -C symbol-mangling-version=v0"
export CFLAGS_wasm32_unknown_emscripten="-fPIC -fwasm-exceptions -sSUPPORT_LONGJMP"
export PYO3_CROSS_PYTHON_VERSION=3.13 PYO3_CROSS_LIB_DIR="$sysconfig"
export CARGO_PROFILE_RELEASE_OPT_LEVEL=s CARGO_PROFILE_RELEASE_STRIP=true
export MATURIN_PYEMSCRIPTEN_PLATFORM_VERSION=2025_0

cd "src/pydantic_monty-$VERSION"
"$work/venv/bin/maturin" build --release --target wasm32-unknown-emscripten -i python3.13 \
  -Z build-std=std,panic_unwind -o "$out"
