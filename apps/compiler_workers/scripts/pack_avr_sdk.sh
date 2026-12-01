#!/bin/bash
# Packs the mBot's C++ libraries into resources/avr/mbot.tar.zst: the Arduino core and the
# libraries, prebuilt for the ATmega328P, with their headers, sources and license texts.
#
# Usage: pack_avr_sdk.sh <arduino-resources checkout> <toolchain bin folder>
#
# - arduino-resources: https://github.com/OpenRoberta/arduino-resources, commit e2bb640, for MeDrive
#   and NEPODefs.h
# - toolchain: avr-gcc 7.3.0-atmel3.6.1-arduino7, see docker/Dockerfile
#
# The other sources are downloaded and checked against their SHA-256.
set -euo pipefail

rsc="$(realpath "$1")/RobotArdu/libraries"
gcc="$(realpath "$2")"
out="$(realpath "$(dirname "$0")/../resources")/avr"

core_url=https://downloads.arduino.cc/cores/staging/avr-1.8.6.tar.bz2
core_sha=ff1d17274b5a952f172074bd36c3924336baefded0232e10982f8999c2f7c3b6
makeblock_commit=3a0e66bac4596d90749c2d35d8b60ec79f12e5e0 # v3.27
makeblock_sha=a39fb8b2402ac44bdc96264be170c31a696f00049a8e548450f61d7ee866550a
stl_commit=a9c82de598ba3dec75cd6092c8927c7201b4146c # the OpenRoberta fork of ArduinoSTL 1.1.0
stl_sha=666c2bf6728411fb73a1be3706d4ab516be2ab4eab882fbc6d00a05d8e3f3cca

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
cd "$work"

download() {
  curl -fsSL -o "$2" "$1"
  echo "$3  $2" | sha256sum --check --quiet
}
download "$core_url" core.tar.bz2 "$core_sha"
download "https://github.com/Makeblock-official/Makeblock-Libraries/archive/$makeblock_commit.tar.gz" \
  makeblock.tar.gz "$makeblock_sha"
download "https://github.com/OpenRoberta/ArduinoSTL/archive/$stl_commit.tar.gz" stl.tar.gz "$stl_sha"
mkdir in
tar -xjf core.tar.bz2 -C in
tar -xzf makeblock.tar.gz -C in
tar -xzf stl.tar.gz -C in

# The pack: core/, variant/, libraries/<name>/ (headers and sources) and lib/*.a.
sdk="$work/sdk"
mkdir -p "$sdk/lib" "$sdk/libraries"
cp -r in/avr-1.8.6/cores/arduino "$sdk/core"
cp -r in/avr-1.8.6/variants/standard "$sdk/variant"
for library in Wire SPI SoftwareSerial EEPROM; do
  cp -r "in/avr-1.8.6/libraries/$library/src" "$sdk/libraries/$library"
done
cp -r "in/Makeblock-Libraries-$makeblock_commit/src" "$sdk/libraries/Makeblock"
cp "$rsc/Makeblock/MeDrive.h" "$rsc/Makeblock/MeDrive.cpp" "$sdk/libraries/Makeblock/"
cp -r "$rsc/RobertaFunctions" "$sdk/libraries/RobertaFunctions"
cp -r "in/ArduinoSTL-$stl_commit/src" "$sdk/libraries/ArduinoSTL"
# The Arduino core and ArduinoSTL are under the LGPL 2.1, Makeblock's libraries under the GPL 2.
mkdir "$sdk/licenses"
cp "in/ArduinoSTL-$stl_commit/LICENSE" "$sdk/licenses/LGPL-2.1.txt"
cp in/avr-1.8.6/bootloaders/stk500v2/License.txt "$sdk/licenses/GPL-2.0.txt"
cat >"$sdk/licenses/README.txt" <<EOF
Arduino AVR core 1.8.6 (core/, variant/, libraries/{Wire,SPI,SoftwareSerial,EEPROM}): LGPL-2.1
  $core_url
Makeblock libraries v3.27 (libraries/Makeblock, with MeDrive of OpenRoberta): GPL-2.0
  https://github.com/Makeblock-official/Makeblock-Libraries/tree/$makeblock_commit
ArduinoSTL, OpenRoberta fork (libraries/ArduinoSTL): LGPL-2.1
  https://github.com/OpenRoberta/ArduinoSTL/tree/$stl_commit
NEPODefs.h (libraries/RobertaFunctions): OpenRoberta, https://github.com/OpenRoberta/arduino-resources
lib/core.a and lib/libora.a are built from these sources by pack_avr_sdk.sh of EDU Lab.
EOF

# The flags of the compiler worker's build (avr_cpp.ts), without link-time optimization.
flags=(-c -Os -w -ffunction-sections -fdata-sections -mmcu=atmega328p -DF_CPU=16000000L
  -DARDUINO=10810 -DARDUINO_AVR_UNO -DARDUINO_ARCH_AVR -I"$sdk/core" -I"$sdk/variant")
for library in "$sdk"/libraries/*/; do flags+=(-I"$library"); done
cxx_flags=(-std=gnu++11 -fpermissive -fno-exceptions -fno-threadsafe-statics -Wno-error=narrowing)

# Compiles the sources of a folder into the archive.
build() {
  local name=$1 dir=$2 objects="$work/obj/$1"
  mkdir -p "$objects"
  while IFS= read -r -d '' source; do
    local object="$objects/$(echo "${source#"$dir"/}" | tr / _).o"
    case "$source" in
      *.cpp) "$gcc/avr-g++" "${flags[@]}" "${cxx_flags[@]}" "$source" -o "$object" ;;
      *.c) "$gcc/avr-gcc" "${flags[@]}" -std=gnu11 "$source" -o "$object" ;;
      *.S) "$gcc/avr-gcc" "${flags[@]}" -x assembler-with-cpp "$source" -o "$object" ;;
    esac
  done < <(find "$dir" -type f \( -name '*.cpp' -o -name '*.c' -o -name '*.S' \) -print0 | sort -z)
  rm -f "$sdk/lib/$name.a"
  "$gcc/avr-gcc-ar" rcsD "$sdk/lib/$name.a" "$objects"/*.o
}
build core "$sdk/core"
for library in Wire SPI SoftwareSerial Makeblock ArduinoSTL; do
  build "lib$library" "$sdk/libraries/$library"
done
"$gcc/avr-gcc-ar" rcsD "$sdk/lib/libora.a" "$work"/obj/lib*/*.o
rm "$sdk"/lib/lib{Wire,SPI,SoftwareSerial,Makeblock,ArduinoSTL}.a

# Only what the build needs: headers, archives, and the sources and license texts of the libraries.
find "$sdk" -type f -not \( -name '*.h' -o -name '*.c' -o -name '*.cpp' -o -name '*.S' \
  -o -name '*.a' -o -path '*/licenses/*' -o -name 'new' -o -path '*/ArduinoSTL/*' \) -delete
find "$sdk" -type d -empty -delete
find "$sdk" -type d -exec chmod 755 {} + -o -type f -exec chmod 644 {} +

mkdir -p "$out"
cd "$sdk"
tar --sort=name --mtime='2000-01-01 00:00Z' --owner=0 --group=0 --numeric-owner -cf - . |
  zstd -19 --quiet --force -o "$out/mbot.tar.zst"
ls -l "$out"
