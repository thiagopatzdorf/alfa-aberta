#!/usr/bin/env bash
# Monta o núcleo Rust (nucleo/) em public/motor/nucleo.wasm e grava o carimbo que o teste confere:
# quem mexer no Rust e esquecer de montar leva vermelho em test/nucleo.test.mjs, sem precisar de Rust no CI.
# Precisa de: rustup target add wasm32-unknown-unknown
set -euo pipefail
cd "$(dirname "$0")/.."
cargo build --manifest-path nucleo/Cargo.toml --release --target wasm32-unknown-unknown --locked
cp nucleo/target/wasm32-unknown-unknown/release/alfa_nucleo.wasm public/motor/nucleo.wasm
node bin/carimbo_nucleo.mjs --gravar
ls -l public/motor/nucleo.wasm
