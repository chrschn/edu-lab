#!/bin/bash
# Packs the Calliope C++ libraries into resources/calliope/sdk2016.tar.zst and sdk2017.tar.zst.
#
# Usage: pack_calliope_sdk.sh [toolchain bin folder]
#
# Fetches the Calliope libraries from upstream (pinned by commit/release and SHA-256) and compiles
# the Grove add-on libraries for the 2017 SDK with Arm GNU Toolchain 9-2019-q4-major. When no
# toolchain folder is passed, ARM_GCC_BIN_DIR, .cache/toolchain/*/bin and PATH are searched.
set -euo pipefail

scripts="$(realpath "$(dirname "$0")")"
here="$(realpath "$scripts/..")"
out="$here/resources/calliope"

find_gcc() {
  if [ -n "${1:-}" ]; then
    realpath "$1"
    return
  fi
  if [ -n "${ARM_GCC_BIN_DIR:-}" ]; then
    realpath "$ARM_GCC_BIN_DIR"
    return
  fi
  for candidate in "$here"/.cache/toolchain/*/bin; do
    if [ -x "$candidate/arm-none-eabi-g++" ]; then
      realpath "$candidate"
      return
    fi
  done
  if command -v arm-none-eabi-g++ >/dev/null 2>&1; then
    dirname "$(command -v arm-none-eabi-g++)"
    return
  fi
  echo "arm-none-eabi-g++ not found; install the Arm GNU Toolchain (see README.md) or pass its bin folder." >&2
  exit 1
}

gcc="$(find_gcc "${1:-}")"

rsc_commit=fb55a6ef779bb8781fc3282e88f89b0d9f3e5d7f
rsc_url="https://github.com/OpenRoberta/ora-cc-rsc/archive/$rsc_commit.tar.gz"
rsc_sha=dd5bd884b80db1e672ed001aa22237652dcb640eddad5972a5d499b6b264798c
zip_url=https://github.com/OpenRoberta/microbit/releases/download/v2.2.4/microbit.zip
zip_sha=06fd57f91700dbc6214f3d6ccf4b2dd8b4727434427369dc9225deb717a68873

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

download() {
  curl -fsSL -o "$2" "$1"
  echo "$3  $2" | sha256sum --check --quiet
}

download "$rsc_url" "$work/ora-cc-rsc.tar.gz" "$rsc_sha"
download "$zip_url" "$work/microbit.zip" "$zip_sha"

mkdir -p "$out" "$work/in2017"
tar -xzf "$work/ora-cc-rsc.tar.gz" -C "$work" "ora-cc-rsc-$rsc_commit/RobotMbed"
rsc="$work/ora-cc-rsc-$rsc_commit/RobotMbed"
cp -r --no-preserve=mode "$rsc/libs2016" "$work/in2016"
unzip -q "$work/microbit.zip" -d "$work/in2017"

# The release of the 2017 libraries lacks the libraries for the Grove modules. compileLibrary.sh
# archives with a plain `ar`: the toolchain's, which the compiler image has without binutils.
mkdir "$work/bin"
ln -s "$gcc/arm-none-eabi-ar" "$work/bin/ar"
cp "$rsc/ext-libs/NEPODefs.h" "$work/in2017/microbit/inc/"
for library in FourDigitDisplay Grove_LED_Bar Sht31; do
  cp -r --no-preserve=mode "$rsc/ext-libs/$library" "$work/in2017/"
  mkdir -p "$work/in2017/$library/target"
  (cd "$work" && PATH="$work/bin:$PATH" bash "$rsc/compileLibrary.sh" "$gcc/" "$library" \
    "in2017/$library" in2017 >"$work/$library.log" 2>&1) || { cat "$work/$library.log"; exit 1; }
done

for year in 2016 2017; do
  in="$work/in$year"
  sdk="$work/sdk$year"
  mkdir "$sdk"
  cd "$in"

  # Libraries without debug information; the Bluetooth variants (-b) only exist for 2017.
  for library in *.a; do
    [[ "$year" == 2016 && "$library" == *-b.a ]] && continue
    cp "$library" "$sdk/"
    "$gcc/arm-none-eabi-strip" --strip-debug --enable-deterministic-archives "$sdk/$library"
  done

  # Headers (of the other mbed boards: none), license texts, and the sources of the LGPL library.
  find . \( -name '*.h' -o -iname '*licen*' -o -iname 'apache-2.0.txt' -o -iname 'BSD-3*' \) \
    -not -path './mbed-classic/targets/*' -exec cp --parents {} "$sdk/" \;
  for folder in hal/TARGET_NORDIC cmsis/TARGET_NORDIC; do
    find "mbed-classic/targets/$folder" -name '*.h' -exec cp --parents {} "$sdk/" \;
  done
  cp mbed-classic/targets/cmsis/*.h "$sdk/mbed-classic/targets/cmsis/"
  cp FourDigitDisplay/FourDigitDisplay.cpp "$sdk/FourDigitDisplay/"

  # The linker script and the images that the program is merged with.
  cp NRF51822_16K.ld BLE_BOOTLOADER_RESERVED.hex s110_nrf51822_8.0.0_softdevice.hex "$sdk/"
  find "$sdk" -name '.yotta*' -delete

  # The license texts that the libraries' own LICENSE files refer to but don't contain.
  mkdir "$sdk/licenses"
  cp "$scripts/../../../LICENSE" "$sdk/licenses/Apache-2.0.txt"
  cp "$scripts/licenses/LGPL-2.1.txt" "$sdk/licenses/"
  cp "$scripts/licenses/calliope_README.txt" "$sdk/licenses/README.txt"

  cd "$sdk"
  find . -type d -exec chmod 755 {} + -o -type f -exec chmod 644 {} +
  tar --sort=name --mtime='2000-01-01 00:00Z' --owner=0 --group=0 --numeric-owner -cf - . |
    zstd -19 --quiet --force -o "$out/sdk$year.tar.zst"
done
ls -l "$out"
