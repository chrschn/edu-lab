#!/bin/bash
# Packs the C++ libraries of AVR boards into resources/avr/<pack>.tar.zst: the Arduino core and
# the libraries, prebuilt for the board's MCU, with their headers, sources and license texts.
#
# Usage: pack_avr_sdk.sh <pack|all> [toolchain bin folder]
#
# - pack: mbot (the mBot's mCore), arduino_uno or arduino_nano (parts wired to the pins), rob3rta
#   or bob3 (EDU Lab's library in libraries/nibo and libraries/<pack>, without the Arduino core),
#   or all (builds every pack)
# - toolchain: avr-gcc 7.3.0-atmel3.6.1-arduino7, see docker/Dockerfile. When omitted,
#   AVR_GCC_BIN_DIR, .cache/toolchain/*/bin and PATH are searched.
#
# Upstream sources are downloaded and checked against their SHA-256.
set -euo pipefail

pack="${1:-all}"
here="$(realpath "$(dirname "$0")/..")"
out="$here/resources/avr"

find_gcc() {
  if [ -n "${1:-}" ]; then
    realpath "$1"
    return
  fi
  if [ -n "${AVR_GCC_BIN_DIR:-}" ]; then
    realpath "$AVR_GCC_BIN_DIR"
    return
  fi
  for candidate in "$here"/.cache/toolchain/*/bin; do
    if [ -x "$candidate/avr-g++" ]; then
      realpath "$candidate"
      return
    fi
  done
  if command -v avr-g++ >/dev/null 2>&1; then
    dirname "$(command -v avr-g++)"
    return
  fi
  echo "avr-g++ not found; install the AVR toolchain (see README.md) or pass its bin folder." >&2
  exit 1
}

gcc="$(find_gcc "${2:-}")"

if [ "$pack" = all ]; then
  for target in mbot arduino_uno arduino_nano rob3rta bob3; do
    "$0" "$target" "$gcc"
  done
  exit 0
fi

# The board's variant and define, or the NIBO robot's MCU, define and name.
case "$pack" in
  mbot | arduino_uno) variant=standard board=ARDUINO_AVR_UNO ;;
  arduino_nano) variant=eightanaloginputs board=ARDUINO_AVR_NANO ;;
  rob3rta) mcu=atmega328pb define=_ROB3RTA_ name=ROB3RTA ;;
  bob3) mcu=atmega88 define=_BOB3_ name=BOB3 ;;
  *) echo "Unknown pack: $pack" >&2 && exit 1 ;;
esac

# Each component's version and the SHA-256 of its archive.
core_v=1.8.8 # Arduino AVR core
core_url="https://downloads.arduino.cc/cores/staging/avr-$core_v.tar.bz2"
core_sha=a234c2a43dcd01ce54be665806f183b8e6ec4e966d2e3e0c3358b63023d6390c
nepo_commit=e2bb64036e8137afa269faa1bdc7cbca0fe91be1 # OpenRoberta/arduino-resources, for NEPODefs.h
nepo_url="https://raw.githubusercontent.com/OpenRoberta/arduino-resources/$nepo_commit/RobotArdu/libraries/RobertaFunctions/NEPODefs.h"
nepo_sha=b69064e546841241d54090c4d5e886afa1c6ad25a86b047cb60b949a4f776fae
stl_commit=a9c82de598ba3dec75cd6092c8927c7201b4146c # the OpenRoberta fork of ArduinoSTL 1.1.0
stl_url="https://github.com/OpenRoberta/ArduinoSTL/archive/$stl_commit.tar.gz"
stl_sha=666c2bf6728411fb73a1be3706d4ab516be2ab4eab882fbc6d00a05d8e3f3cca
makeblock_commit=3a0e66bac4596d90749c2d35d8b60ec79f12e5e0 # v3.27
makeblock_url="https://github.com/Makeblock-official/Makeblock-Libraries/archive/$makeblock_commit.tar.gz"
makeblock_sha=a39fb8b2402ac44bdc96264be170c31a696f00049a8e548450f61d7ee866550a
# The libraries of the parts wired to an Arduino.
servo_v=1.3.0
servo_url="https://github.com/arduino-libraries/Servo/archive/refs/tags/$servo_v.tar.gz"
servo_sha=7b829d24f9165e9d2689d157568f066f290cbe41734a9384b9a06250a69e7993
stepper_v=1.1.3
stepper_url="https://github.com/arduino-libraries/Stepper/archive/refs/tags/$stepper_v.tar.gz"
stepper_sha=ec85ed77d68b026502276a1f2b60bbf5bad427f3a718cb5eb2de107b8f665afe
lcd_commit=439ae314b3d8b3c8c2f22d11dac357754539e161 # LiquidCrystal 1.0.7 with a fix for newer cores
lcd_url="https://github.com/n-gineer/LiquidCrystal/archive/$lcd_commit.tar.gz"
lcd_sha=560f27c299cd56073226ef5475031f5cef904ed2cacd2e33a6a8e55479db646a
gfx_v=2.0.1
gfx_url="https://github.com/adafruit/Adafruit-GFX-Library/archive/refs/tags/$gfx_v.tar.gz"
gfx_sha=6c58e50cf0a89936047d3179e4f89167ae4c7666873b9652ce8a9e9c969e49ca
ssd1306_v=2.5.18
ssd1306_url="https://github.com/adafruit/Adafruit_SSD1306/archive/refs/tags/$ssd1306_v.tar.gz"
ssd1306_sha=21026846b2c10fb30227e8e7e328f580e0f30e8d9bf34b2a2008888886c6bedc
busio_v=1.17.4
busio_url="https://github.com/adafruit/Adafruit_BusIO/archive/refs/tags/$busio_v.tar.gz"
busio_sha=59efa3acd5466e381c1b0313d5f0e824832db1bb24e4e328667e12b7d235d56d
dht_v=1.4.7
dht_url="https://github.com/adafruit/DHT-sensor-library/archive/refs/tags/$dht_v.tar.gz"
dht_sha=264b6b8a8ba6494e70b28e729972ab090a3b8247b92305be972c82088b096e45
irremote_v=4.7.1
irremote_url="https://github.com/Arduino-IRremote/Arduino-IRremote/archive/refs/tags/v$irremote_v.tar.gz"
irremote_sha=c872118d4afab7948b5a14004a1874ff410b2dfce1376b64eb5b1fe628354938
rfid_v=1.4.12 # MFRC522
rfid_url="https://github.com/miguelbalboa/rfid/archive/refs/tags/$rfid_v.tar.gz"
rfid_sha=3a4c043ef54869632d2a1f70a5de7a3e4df85fe4cf2587588af411d0f9860bac

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
cd "$work"
sdk="$work/sdk"
cxx_flags=(-std=gnu++11 -fpermissive -fno-exceptions -fno-threadsafe-statics -Wno-error=narrowing)

# Compiles the sources of a folder into the archive, with $flags and $cxx_flags.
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

# Keeps only what the build needs (headers, archives, and the sources and license texts of the
# libraries) and writes the pack.
finish() {
  find "$sdk" -type f -not \( -name '*.h' -o -name '*.hpp' -o -name '*.c' -o -name '*.cpp' \
    -o -name '*.S' -o -name '*.a' -o -path '*/licenses/*' -o -name 'new' -o -path '*/ArduinoSTL/*' \) \
    -delete
  find "$sdk" -type d -empty -delete
  find "$sdk" -type d -exec chmod 755 {} + -o -type f -exec chmod 644 {} +

  mkdir -p "$out"
  cd "$sdk"
  tar --sort=name --mtime='2000-01-01 00:00Z' --owner=0 --group=0 --numeric-owner -cf - . |
    zstd -19 --quiet --force -o "$out/$pack.tar.zst"
  ls -l "$out/$pack.tar.zst"
}

# ROB3RTA and BOB3: only EDU Lab's library, whose main() takes the place of the Arduino core's. The
# robot's own files join the ones both robots share in one folder.
if [ -n "${mcu:-}" ]; then
  mkdir -p "$sdk/lib" "$sdk/libraries" "$sdk/licenses"
  lib="$sdk/libraries/$pack"
  cp -r "$here/libraries/nibo" "$lib"
  cp "$here/libraries/$pack"/* "$lib/"
  sed -n '/^Copyright/,/SUCH DAMAGE\./p' "$lib/analog.c" >"$sdk/licenses/BSD-nicai.txt"
  cat >"$sdk/licenses/README.txt" <<EOF
$name library (libraries/$pack): EDU Lab, Apache-2.0; analog.c, analog.h, iodefs.h and
  iodefs_$pack.h: nicai-systems, BSD-3-Clause, see BSD-nicai.txt
  https://github.com/OpenRoberta/arduino-resources/tree/41916ef/$pack
lib/libora.a is built from these sources by pack_avr_sdk.sh of EDU Lab.
EOF
  flags=(-c -Os -w -ffunction-sections -fdata-sections "-mmcu=$mcu" -DF_CPU=8000000L "-D$define"
    -I"$lib")
  build libora "$lib"
  finish
  exit 0
fi

download() {
  curl -fsSL -o "$2" "$1"
  echo "$3  $2" | sha256sum --check --quiet
}
mkdir in
download "$core_url" core.tar.bz2 "$core_sha"
download "$nepo_url" NEPODefs.h "$nepo_sha"
download "$stl_url" stl.tar.gz "$stl_sha"
tar -xjf core.tar.bz2 -C in
tar -xzf stl.tar.gz -C in
if [ "$pack" = mbot ]; then
  download "$makeblock_url" makeblock.tar.gz "$makeblock_sha"
  tar -xzf makeblock.tar.gz -C in
else
  download "$servo_url" servo.tar.gz "$servo_sha"
  download "$stepper_url" stepper.tar.gz "$stepper_sha"
  download "$lcd_url" lcd.tar.gz "$lcd_sha"
  download "$gfx_url" gfx.tar.gz "$gfx_sha"
  download "$ssd1306_url" ssd1306.tar.gz "$ssd1306_sha"
  download "$busio_url" busio.tar.gz "$busio_sha"
  download "$dht_url" dht.tar.gz "$dht_sha"
  download "$irremote_url" irremote.tar.gz "$irremote_sha"
  download "$rfid_url" rfid.tar.gz "$rfid_sha"
  for archive in servo stepper lcd gfx ssd1306 busio dht irremote rfid; do
    tar -xzf "$archive.tar.gz" -C in
  done
fi

# The pack: core/, variant/, libraries/<name>/ (headers and sources) and lib/*.a.
core="in/ArduinoCore-avr-$core_v"
mkdir -p "$sdk/lib" "$sdk/libraries"
cp -r "$core/cores/arduino" "$sdk/core"
cp -r "$core/variants/$variant" "$sdk/variant"
# The Nano's variant includes the standard one's pins.
if [ "$variant" != standard ]; then cp -r "$core/variants/standard" "$sdk/standard"; fi
for library in Wire SPI SoftwareSerial EEPROM; do
  cp -r "$core/libraries/$library/src" "$sdk/libraries/$library"
done
mkdir "$sdk/licenses"
if [ "$pack" = mbot ]; then
  cp -r "in/Makeblock-Libraries-$makeblock_commit/src" "$sdk/libraries/Makeblock"
  # Drop unused files whose licenses conflict with GPL-2.0 (MeHumitureSensor is GPL-3.0,
  # MePressureSensor has no license header).
  rm -f "$sdk/libraries/Makeblock"/MeHumitureSensor.{h,cpp} \
    "$sdk/libraries/Makeblock"/MePressureSensor.{h,cpp}
  sed -i '/MeHumitureSensor\.h/d' "$sdk/libraries/Makeblock"/*.h
fi
mkdir "$sdk/libraries/RobertaFunctions"
cp NEPODefs.h "$sdk/libraries/RobertaFunctions/"
cp -r "in/ArduinoSTL-$stl_commit/src" "$sdk/libraries/ArduinoSTL"
# abi.cpp is GPL-2.0+ without a linking exception and compiles to nothing under ARDUINO.
rm -f "$sdk/libraries/ArduinoSTL/abi/abi.cpp"
if [ "$pack" != mbot ]; then
  # Servo's sources for the AVR only, which its header includes as avr/.
  mkdir "$sdk/libraries/Servo"
  cp "in/Servo-$servo_v/src/Servo.h" "$sdk/libraries/Servo/"
  cp -r "in/Servo-$servo_v/src/avr" "$sdk/libraries/Servo/avr"
  cp -r "in/Stepper-$stepper_v/src" "$sdk/libraries/Stepper"
  cp -r "in/LiquidCrystal-$lcd_commit/src" "$sdk/libraries/LiquidCrystal"
  cp -r "$here/libraries/lcd_i2c" "$sdk/libraries/lcd_i2c"
  # Without the GFX library's fonts, which the programs don't use.
  cp -r "in/Adafruit-GFX-Library-$gfx_v/src" "$sdk/libraries/Adafruit_GFX"
  rm -r "$sdk/libraries/Adafruit_GFX/Fonts"
  mkdir "$sdk/libraries/Adafruit_SSD1306" "$sdk/libraries/Adafruit_BusIO"
  cp "in/Adafruit_SSD1306-$ssd1306_v"/*.{h,cpp} "$sdk/libraries/Adafruit_SSD1306/"
  cp "in/Adafruit_BusIO-$busio_v"/*.{h,cpp} "$sdk/libraries/Adafruit_BusIO/"
  # The DHT sensor without its unified sensor interface, which needs another library.
  mkdir "$sdk/libraries/DHT"
  cp "in/DHT-sensor-library-$dht_v"/DHT.{h,cpp} "$sdk/libraries/DHT/"
  cp -r "in/Arduino-IRremote-$irremote_v/src" "$sdk/libraries/IRremote"
  # Drop the unused TinyIR receiver and sender and the GPL-3.0+ command dispatcher; IRremote.hpp's
  # decoders include the GPL-3.0+ LongUnion.h, TinyIR.h and LocalDebugLevel*.h.
  rm "$sdk/libraries/IRremote"/{TinyIRReceiver,TinyIRSender,IRCommandDispatcher}.hpp \
    "$sdk/libraries/IRremote/IRCommandDispatcher.h"
  cp -r "in/rfid-$rfid_v/src" "$sdk/libraries/MFRC522"
  cp "in/Arduino-IRremote-$irremote_v/LICENSE" "$sdk/licenses/MIT-IRremote.txt"
  cp "in/Adafruit_BusIO-$busio_v/LICENSE" "$sdk/licenses/MIT-Adafruit_BusIO.txt"
  cp "in/DHT-sensor-library-$dht_v/license.txt" "$sdk/licenses/MIT-DHT.txt"
  cp "in/Adafruit-GFX-Library-$gfx_v/license.txt" "$sdk/licenses/BSD-Adafruit_GFX.txt"
  cp "in/Adafruit_SSD1306-$ssd1306_v/license.txt" "$sdk/licenses/BSD-Adafruit_SSD1306.txt"
  cp "in/rfid-$rfid_v/UNLICENSE" "$sdk/licenses/Unlicense-MFRC522.txt"
fi
# The Arduino core and ArduinoSTL are under the LGPL 2.1, Makeblock's libraries under the GPL 2.
cp "in/ArduinoSTL-$stl_commit/LICENSE" "$sdk/licenses/LGPL-2.1.txt"
if [ "$pack" = mbot ]; then
  cp "$core/bootloaders/stk500v2/License.txt" "$sdk/licenses/GPL-2.0.txt"
  cat >"$sdk/licenses/README.txt" <<EOF
Arduino AVR core $core_v (core/, variant/, libraries/{Wire,SPI,SoftwareSerial,EEPROM}): LGPL-2.1
  $core_url
Makeblock libraries v3.27 (libraries/Makeblock, without MeHumitureSensor/MePressureSensor): GPL-2.0
  https://github.com/Makeblock-official/Makeblock-Libraries/tree/$makeblock_commit
ArduinoSTL, OpenRoberta fork (libraries/ArduinoSTL, without abi/abi.cpp): LGPL-2.1
  https://github.com/OpenRoberta/ArduinoSTL/tree/$stl_commit
NEPODefs.h (libraries/RobertaFunctions): OpenRoberta, Apache-2.0
  https://github.com/OpenRoberta/arduino-resources/tree/$nepo_commit
lib/core.a and lib/libora.a are built from these sources by pack_avr_sdk.sh of EDU Lab.
EOF
else
  cat >"$sdk/licenses/README.txt" <<EOF
Arduino AVR core $core_v (core/, variant/, standard/, libraries/{Wire,SPI,SoftwareSerial,EEPROM}):
  LGPL-2.1, $core_url
ArduinoSTL, OpenRoberta fork (libraries/ArduinoSTL, without abi/abi.cpp): LGPL-2.1
  https://github.com/OpenRoberta/ArduinoSTL/tree/$stl_commit
Servo $servo_v (libraries/Servo), Stepper $stepper_v (libraries/Stepper): LGPL-2.1
  $servo_url
  $stepper_url
LiquidCrystal 1.0.7, n-gineer fork (libraries/LiquidCrystal): LGPL-2.1
  https://github.com/n-gineer/LiquidCrystal/tree/$lcd_commit
Adafruit GFX Library $gfx_v, Adafruit SSD1306 $ssd1306_v: BSD, see BSD-*.txt
  $gfx_url
  $ssd1306_url
Adafruit BusIO $busio_v, DHT sensor library $dht_v (DHT.h, DHT.cpp), IRremote $irremote_v (without
  TinyIR and IRCommandDispatcher): MIT (LongUnion.h, TinyIR.h and LocalDebugLevel*.h in
  IRremote: GPL-3.0+), see MIT-*.txt
  $busio_url
  $dht_url
  $irremote_url
MFRC522 $rfid_v (libraries/MFRC522): Unlicense, see Unlicense-MFRC522.txt
  $rfid_url
lcd_i2c (libraries/lcd_i2c): EDU Lab, Apache-2.0
NEPODefs.h (libraries/RobertaFunctions): OpenRoberta, Apache-2.0
  https://github.com/OpenRoberta/arduino-resources/tree/$nepo_commit
lib/core.a and lib/libora.a are built from these sources by pack_avr_sdk.sh of EDU Lab.
EOF
fi

# The flags of the compiler worker's build (avr_cpp.ts), without link-time optimization.
flags=(-c -Os -w -ffunction-sections -fdata-sections -mmcu=atmega328p -DF_CPU=16000000L
  -DARDUINO=10810 "-D$board" -DARDUINO_ARCH_AVR -I"$sdk/core" -I"$sdk/variant")
for library in "$sdk"/libraries/*/; do flags+=(-I"$library"); done

build core "$sdk/core"
# The libraries with sources; EEPROM, RobertaFunctions and IRremote are headers only.
compiled=(Wire SPI SoftwareSerial)
if [ "$pack" = mbot ]; then
  compiled+=(Makeblock)
else
  compiled+=(Servo Stepper LiquidCrystal lcd_i2c Adafruit_GFX Adafruit_SSD1306 Adafruit_BusIO DHT
    MFRC522)
fi
compiled+=(ArduinoSTL)
for library in "${compiled[@]}"; do
  build "lib$library" "$sdk/libraries/$library"
done
"$gcc/avr-gcc-ar" rcsD "$sdk/lib/libora.a" "$work"/obj/lib*/*.o
for library in "${compiled[@]}"; do rm "$sdk/lib/lib$library.a"; done
finish
