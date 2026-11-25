#!/bin/sh
# Builds blink.bin (raw .text+.rodata at 0x40380000) with rustup's riscv32imc target and llvm-objcopy.
# One-time: rustup target add riscv32imc-unknown-none-elf && rustup component add llvm-tools
set -e
cd "$(dirname "$0")"
[ -f "$HOME/.cargo/env" ] && . "$HOME/.cargo/env"
RUSTFLAGS="-C link-arg=-Tlink.ld -C link-arg=--nmagic" cargo build --release --target riscv32imc-unknown-none-elf
mkdir -p target
OBJCOPY="$(find "$(rustc --print sysroot)" -name llvm-objcopy | head -1)"
[ -n "$OBJCOPY" ] || { echo "llvm-objcopy missing: rustup component add llvm-tools" >&2; exit 1; }
"$OBJCOPY" -O binary target/riscv32imc-unknown-none-elf/release/rust-blink target/blink.bin
# pad to a word multiple
SZ=$(wc -c < target/blink.bin); PAD=$(( (4 - SZ % 4) % 4 )); [ "$PAD" -eq 0 ] || head -c "$PAD" /dev/zero >> target/blink.bin
ls -l target/blink.bin
