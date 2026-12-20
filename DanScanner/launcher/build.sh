#!/bin/sh
# Build the x64 Windows launcher with GNU x86-64 GCC and PE-enabled binutils.
set -eu
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
gcc -m64 -mabi=ms -mno-red-zone -fshort-wchar -ffreestanding -fno-stack-protector \
    -fno-asynchronous-unwind-tables -fno-ident -Os -c launcher/main.c -o "$tmp/launch.o"
# Generate an import library for the seven Win32 functions. Only the import
# library is linked. The dummy DLL used to generate it is never distributed.
nm -u "$tmp/launch.o" | awk '{print $2}' > "$tmp/names"
{ echo "LIBRARY KERNEL32.dll"; echo EXPORTS; cat "$tmp/names"; } > "$tmp/kernel.def"
awk '{print ".globl " $1 "\n" $1 ": ret"}' "$tmp/names" | as --64 -o "$tmp/exports.o"
ld -mi386pep -shared --no-insert-timestamp --out-implib "$tmp/kernel32.lib" \
    -o "$tmp/kernel32.dll" "$tmp/kernel.def" "$tmp/exports.o"
ld -mi386pep --no-insert-timestamp --entry start --subsystem console -s \
    -o DanScanner.exe "$tmp/launch.o" "$tmp/kernel32.lib"
