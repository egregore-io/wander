#!/bin/sh
set -eu
cd "$(dirname "$0")"
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
rustc --edition=2021 --test lib.rs -o "$out/tests"
"$out/tests"
rustup target add wasm32-unknown-unknown
rustc --edition=2021 --crate-type=cdylib --target wasm32-unknown-unknown -C opt-level=3 -C strip=symbols -C panic=abort lib.rs -o "$out/edit.wasm"
cp "$out/edit.wasm" edit.wasm
sha256sum edit.wasm
if [ "${1:-}" = "--print" ]; then
  base64 edit.wasm
fi
