# Third-Party Notices

EDU Lab is licensed under the Apache License 2.0 (see [LICENSE](LICENSE)).

This file lists third-party material that is copied into the repository rather than installed as
an npm package. The npm packages bundled into the web app are listed with their license texts in
`licenses.txt`, which the web build generates next to `index.html` (see
`apps/web/licenses_text.ts`). That file also includes this one, [NOTICE](NOTICE), and the font
licenses.

All of this material is served from the lab's own origin: the web app loads no fonts, icons,
images, sounds, or scripts from third-party servers.

## Open Roberta Lab

EDU Lab is a reimplementation of the Open Roberta Lab and follows its code base. The
material below is derived from it; the Open Roberta Lab's NOTICE is carried over in
[NOTICE](NOTICE).

- **Copyright:** The Open Roberta Project (Fraunhofer IAIS). The rights to the project are now
  held by Roberta Education gGmbH.
- **Source:** https://github.com/OpenRoberta/openroberta-lab and its Blockly fork
  https://github.com/OpenRoberta/blockly
- **License:** Apache License 2.0, the same text as [LICENSE](LICENSE)
- **Used in:**
  - `packages/platforms/assets/backgrounds/`: simulation backgrounds, from the Open Roberta Lab's
    `simBackgrounds`
  - `packages/platforms/assets/robot_views/`: robot views, from the Open Roberta Lab's robot
    images; `calliope.svg` and `calliope_v3.svg` come from `simBackgrounds/calliopeBackground.svg`
    and `calliopeV3Background.svg`, with touch areas for the pins and an ID for the logo added
  - `packages/platforms/assets/platform_photos/`: photos of the robot platforms on the landing
    page, unchanged, from the Open Roberta Lab's `css/img/system_preview/`, except for those
    listed under [EDU Lab's own platform photos](#edu-labs-own-platform-photos)
  - `packages/i18n/src/locales/`: block texts and their translations, from the Blockly fork's
    `msg/js/<locale>.js` (extracted by `packages/i18n/scripts/extract_legacy_locales.ts`)
  - `packages/platforms/src/manifests/`: the hardware catalogues (connectors, their pins and
    ports, and the connections of each component type), from the Blockly fork's
    `blocks/robConfigDefinitions.js` and `blocks/robBrick.js` and the Open Roberta Lab's
    `configuration.toolbox.xml` files
  - `packages/core_ast/src/__tests__/fixtures/legacy_configurations/`: the default robot
    configurations, from the Open Roberta Lab's `configuration.default.xml` files
  - `packages/core_ast/src/__tests__/fixtures/legacy_programs/`: SPIKE, Calliope, mBot, Arduino,
    ROB3RTA, BOB3 and xNN programs, from the Open Roberta Lab's cross-compiler tests
    (`crossCompilerTests/robotSpecific/` and, filled into its Calliope and xNN templates,
    `common/`), and the code it generates for the xNN, Arduino Uno, ROB3RTA and BOB3 programs
    (`crossCompilerTests/_expected/`)
  - `packages/platforms/src/ev3_pictures.ts`: the predefined pictures of the EV3 display, from
    the Open Roberta Lab's `Ev3PythonVisitor.java`
  - `packages/platforms/src/predefined_images.ts`: the predefined 5×5 images, from the Open Roberta
    Lab's `PredefinedImage.java` (`RobotSpike`)
  - `packages/core_ast/src/visitors/codegens/pybricks_python.ts`: the Pybricks helper functions,
    from the Open Roberta Lab's `spikePybricks.methods.yml`
  - `packages/core_ast/src/visitors/codegens/python_robots.ts`: the Calliope mini V3 motor, servo,
    ultrasonic and LED bar helper functions, from the Open Roberta Lab's `calliope.methods.yml`
  - `apps/compiler_workers/src/micropython_hex.ts`: embedding a program into a MicroPython
    runtime image, ported from the lab's `RobotMbed/compile.py` (repository `ora-cc-rsc`)
  - `apps/compiler_workers/src/calliope_cpp.ts`: the compiler and linker options of the Calliope's
    C++ programs, from `ora-cc-rsc`'s `RobotMbed/compile.sh`; `NEPODefs.h` fetched by
    `apps/compiler_workers/scripts/pack_calliope_sdk.sh`, from `RobotMbed/ext-libs/` and `libs2016/`
    there
  - `apps/compiler_workers/src/avr_cpp.ts`: the compiler and linker options of the mBot's C++
    programs, from the `arduino-resources` repository's `build_project_mbot.sh`
  - `NEPODefs.h` fetched by `apps/compiler_workers/scripts/pack_avr_sdk.sh`, from
    `arduino-resources`'s `RobotArdu/libraries/` (commit `e2bb640`); see
    [mBot C++ libraries](#mbot-c-libraries-fetched-on-build)
  - `apps/compiler_workers/resources/micropython/libraries/callibot2.py`: the Calli:bot driver
    of the Calliope mini V3, from `ora-cc-rsc`'s `RobotMbed/runtimeHex/pythonLibraries/`. Fixed
    there: reverse speeds are sent as their magnitude, the unused `time.sleep` import (which
    replaced the board's millisecond `sleep` in the inlined program) is removed, stopping the
    right motor resets its speed, and servo positions are converted to integers.
  - `packages/core_ast/src/neural_network/` and `apps/web/src/extensions/neural_network/`: the
    neural network (xNN) model, its number notation and its editor, ported from the Open Roberta
    Lab's `OpenRobertaWeb/src/app/neuralnetwork/`, which derives from the
    [TensorFlow Playground](#tensorflow-playground); the editor's texts, from its
    `neuralnetwork.msg.js` and the Blockly fork's `msg/js/<locale>.js`
  - Code throughout the repository that ports the Open Roberta Lab's behavior, such as block
    definitions, code generators, the simulation, and robot protocols. For example, the ev3dev
    Python generator (`packages/core_ast/src/visitors/codegens/ev3dev_python.ts`) ports the
    lab's `Ev3PythonVisitor.java`.
- **Changes:** the assets are adapted (e.g. resized, cleaned up, or given element IDs), the
  texts are partly reworded, and ported code is rewritten in TypeScript.

## TensorFlow Playground

The neural network code of the Open Roberta Lab, which EDU Lab ports, is based on the TensorFlow
Playground.

- **Copyright:** 2016 Google Inc.
- **Source:** https://github.com/tensorflow/playground
- **License:** Apache License 2.0, the same text as [LICENSE](LICENSE)
- **Used in:** `packages/core_ast/src/neural_network/` (the activation functions, the forward pass
  and training by backpropagation) and `apps/web/src/extensions/neural_network/` (the network
  view's layout and the training controls)
- **Changes:** rewritten in TypeScript, without D3. The files keep Google's copyright notice in
  their header.

## MicroPython runtime images

- **Copyright:** Damien P. George and the MicroPython contributors; the micro:bit ports by the
  Micro:bit Educational Foundation; the Calliope mini V3 port by Calliope gGmbH
- **Source:** `ora-cc-rsc`'s `RobotMbed/runtimeHex/` (commit `fb55a6e`), built from
  https://github.com/bbcmicrobit/micropython (V1: v1.0.1),
  https://github.com/microbit-foundation/micropython-microbit-v2 (V2: v2.1.2) and its Calliope
  fork (V3: v2.1.2b)
- **License:** MIT, see [MIT License](#mit-license)
- **Used in:** `apps/compiler_workers/resources/micropython/*_runtime.hex.gz`, the images that
  the `mbed-hex-merge` compiler embeds programs into
- **Changes:** gzip-compressed; the uncompressed Intel HEX is unchanged.

## Calliope mini C++ libraries (fetched on build)

This repository does not ship the Calliope C++ SDK binaries. Instead,
`apps/compiler_workers/scripts/pack_calliope_sdk.sh` fetches them from upstream (`ora-cc-rsc`'s
`RobotMbed/libs2016/` and `ext-libs/` at commit `fb55a6e`, and release v2.2.4 of
https://github.com/OpenRoberta/microbit) and packs them locally into
`apps/compiler_workers/resources/calliope/sdk2016.tar.zst` and `sdk2017.tar.zst` (also run by
`apps/compiler_workers/docker/Dockerfile`). They are linked into the programs that the server
compiles for the Calliope mini 1.x and 2.x. The packed archives include the license texts in the
libraries' folders and under `licenses/` (Apache License 2.0 and LGPL 2.1).

- **microbit, microbit-dal** (the Calliope's forks): Copyright 2016 British Broadcasting
  Corporation, provided by Lancaster University; MIT License
- **mbed-classic** and **ble** (BLE API): Copyright ARM Limited; Apache License 2.0, the same text
  as [LICENSE](LICENSE). The CMSIS headers in mbed-classic: Copyright ARM Limited, BSD 3-clause
  license in each file
- **ble-nrf51822** and **nrf51-sdk**: Copyright Nordic Semiconductor ASA and ARM Limited; Apache
  License 2.0 and Nordic's BSD-like license, stated in each file
- **S110 softdevice 8.0.0** (`s110_nrf51822_8.0.0_softdevice.hex`) and the bootloader settings
  (`BLE_BOOTLOADER_RESERVED.hex`): Copyright 2015 Nordic Semiconductor ASA; S110/S120/S130 License
  Agreement (proprietary binary redistribution, in
  `ble-nrf51822/softdevice_nrf51822_licence_agreement.txt`)
- **FourDigitDisplay**: Frankie Chu, changed by Patrick Werner; GNU Lesser General Public License
  2.1 or later. Its source is included in the generated archives so that it can be changed and
  relinked.
- **Grove_LED_Bar**: Copyright 2013 Seeed Technology Inc., changed by Patrick Werner; MIT License
- **Sht31**: written by Limor Fried/Ladyada for Adafruit Industries; BSD license
- **Changes:** debug information and the files of other boards are removed.

## mBot C++ libraries (fetched on build)

This repository does not ship the mBot C++ SDK archive. Instead,
`apps/compiler_workers/scripts/pack_avr_sdk.sh mbot` fetches the upstream sources and builds
`apps/compiler_workers/resources/avr/mbot.tar.zst` locally (also run by
`apps/compiler_workers/docker/Dockerfile`). They are linked into the programs that the server
compiles for the mBot. The generated archive includes the license texts under `licenses/` and the
sources, so that the libraries can be changed and relinked.

- **Arduino AVR core 1.8.8** (core, the `standard` variant, and the Wire, SPI, SoftwareSerial and
  EEPROM libraries, https://downloads.arduino.cc/cores/staging/avr-1.8.8.tar.bz2): Copyright
  Arduino LLC, David A. Mellis, Nicholas Zambetti and others; GNU Lesser General Public License 2.1
  or later
- **Makeblock libraries v3.27** (commit `3a0e66b` of
  https://github.com/Makeblock-official/Makeblock-Libraries, without the unused GPL-3.0
  `MeHumitureSensor` and unlicensed `MePressureSensor` files): Copyright 2012–2016 MakeBlock; GNU
  General Public License 2.0
- **ArduinoSTL** (the Open Roberta fork, commit `a9c82de` of
  https://github.com/OpenRoberta/ArduinoSTL, a port of uClibc++ by Mike Matera, without the unused
  `abi/abi.cpp`): GNU Lesser General Public License 2.1
- **NEPODefs.h**: from the Open Roberta Lab, see [Open Roberta Lab](#open-roberta-lab)

## Arduino C++ libraries (fetched on build)

This repository does not ship the Arduino C++ SDK archives. Instead,
`apps/compiler_workers/scripts/pack_avr_sdk.sh` fetches the upstream sources and builds
`apps/compiler_workers/resources/avr/arduino_uno.tar.zst` and `arduino_nano.tar.zst` locally (also
run by `apps/compiler_workers/docker/Dockerfile`). They are linked into the programs that the
server compiles for the Arduino boards, for the parts wired to their pins. The generated archives
include the license texts under `licenses/` and the sources, so that the libraries can be changed
and relinked.

- **Arduino AVR core 1.8.8** and **ArduinoSTL**, as for the mBot (see
  [mBot C++ libraries](#mbot-c-libraries-fetched-on-build))
- **Servo 1.3.0** (https://github.com/arduino-libraries/Servo, its AVR sources only): Copyright
  2009 Michael Margolis, Arduino; GNU Lesser General Public License 2.1 or later
- **Stepper 1.1.3** (https://github.com/arduino-libraries/Stepper): Tom Igoe, David Mellis and
  others; GNU Lesser General Public License 2.1 or later
- **LiquidCrystal 1.0.7** (the n-gineer fork, commit `439ae31` of
  https://github.com/n-gineer/LiquidCrystal): Arduino, Adafruit; GNU Lesser General Public
  License 2.1 or later
- **Adafruit GFX Library 2.0.1** (https://github.com/adafruit/Adafruit-GFX-Library, without its
  fonts) and **Adafruit SSD1306 2.5.18** (https://github.com/adafruit/Adafruit_SSD1306): Copyright
  2012 Adafruit Industries; BSD License
- **Adafruit BusIO 1.17.4** (https://github.com/adafruit/Adafruit_BusIO): Copyright 2017 Adafruit
  Industries; MIT License
- **DHT sensor library 1.4.7** (https://github.com/adafruit/DHT-sensor-library, `DHT.h` and
  `DHT.cpp`): Copyright 2020 Adafruit Industries; MIT License
- **IRremote 4.7.1** (https://github.com/Arduino-IRremote/Arduino-IRremote, without the unused
  TinyIR receiver and sender and `IRCommandDispatcher`): Copyright 2009 Ken Shirriff and others;
  MIT License (`LongUnion.h`, `TinyIR.h`, `LocalDebugLevelStart.h` and `LocalDebugLevelEnd.h`,
  included by its protocol decoders, are Copyright Armin Joachimsmeyer, GNU General Public License
  3.0 or later)
- **MFRC522 1.4.12** (https://github.com/miguelbalboa/rfid): The Unlicense
- **NEPODefs.h**: from the Open Roberta Lab, see [Open Roberta Lab](#open-roberta-lab)

The I2C LCD library, `apps/compiler_workers/libraries/lcd_i2c/`, is EDU Lab's own: the Open Roberta
Lab's has no license.

## ROB3RTA and BOB3 C++ libraries

The libraries of the ROB3RTA and the BOB3, `apps/compiler_workers/libraries/nibo/` (shared) with
`libraries/rob3rta/` and `libraries/bob3/`, packed and compiled for the ATmega328PB and the ATmega88
into `apps/compiler_workers/resources/avr/rob3rta.tar.zst` and `bob3.tar.zst` on build by
`apps/compiler_workers/scripts/pack_avr_sdk.sh`, are EDU Lab's own, except for their sampling of
the touch pads, arms and sensors:

- **`rob3rta/analog.c`, `analog.h`, `iodefs.h`, `iodefs_rob3rta.h`** and **`bob3/analog.c`,
  `analog.h`, `iodefs.h`, `iodefs_bob3.h`** (unchanged, from `rob3rta/` and `bob3/` at commit
  `41916ef` of https://github.com/OpenRoberta/arduino-resources): Copyright (c) 2015, 2016 by Nils
  Springob, nicai-systems, Germany; BSD 3-Clause License, whose text is in each file's header and in
  the archives under `licenses/`

The vendor's other library files have no license and aren't used. Its IR messages are sent in the
same format, so that robots with either firmware understand each other; the code is EDU Lab's own.
BobDude 1.5.1 of nicai-systems (GNU General Public License 3.0) served as a reference for the
ProgBob's protocol and the HEX records that mark ROB3RTA and BOB3 programs (which the Open Roberta
Lab's `NIBOHexPrefix.java` also lists); no code of it is used.

## Melodies and sound expressions

The simulation plays the melodies and sound expressions of the mbed boards. They are in
`packages/simulator/src/engine/sound_data.ts`; `sounds.ts` next to it ports how CODAL's
synthesizer plays the expressions.

- **Melodies:** `modmusictunes.c` of MicroPython for the micro:bit,
  https://github.com/microbit-foundation/micropython-microbit-v2, Copyright (c) 2015 Damien P.
  George and Nicholas H. Tollervey, MIT License. According to that file, the music is "either in
  the public domain, composed by Nicholas H. Tollervey or the composer is untraceable and covered
  by fair (educational) use". The MicroPython runtime images above contain the same melodies.
  EDU Lab leaves out the `NYAN` melody, whose tune is not in the public domain.
- **Sound expressions:** `SoundExpressions.cpp`, `SoundEmojiSynthesizer.cpp` and
  `SoundSynthesizerEffects.cpp` of https://github.com/lancaster-university/codal-microbit-v2,
  Copyright (c) 2016 British Broadcasting Corporation and Copyright (c) 2017 Lancaster University,
  MIT License

Both are under the MIT License, see [MIT License](#mit-license).

## MIT License

The text of the MIT License, under which the entries above that say so are licensed, each with
the copyright notice given there:

> Permission is hereby granted, free of charge, to any person obtaining a copy of this software and
> associated documentation files (the "Software"), to deal in the Software without restriction,
> including without limitation the rights to use, copy, modify, merge, publish, distribute,
> sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is
> furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all copies or
> substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT
> NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
> NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM,
> DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT
> OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

## MicroPython sensor and display libraries

Copied from `ora-cc-rsc`'s `RobotMbed/runtimeHex/pythonLibraries/` into
`apps/compiler_workers/resources/micropython/libraries/`; the compiler inlines them into Calliope
mini V3 programs that import them. `sht31.py` next to them is EDU Lab's own.

- `tm1637.py`: Copyright 2017 Mike Causer, https://github.com/mcauser/microbit-tm1637, MIT
  License (full text in the file); changed to import `calliopemini`, and `number`, `numbers`
  and `temperature` convert their arguments to integers, so floats no longer raise an error
- `tcs3472.py`: Copyright 2018 Pimoroni Ltd., https://github.com/pimoroni/micropython-envirobit,
  MIT License (full text in the file and in `LICENSE_tcs3472.txt` there); changed to import `calliopemini` and
  without the demo loop

## Pybricks serial framing

- **Copyright:** Copyright (c) 2018-2026 The Pybricks Authors
- **Source:** https://github.com/pybricks/pybricks-micropython (v4.1.3), `lib/pbio/src/cobs.c`
  and the serial message types of `lib/pbio/src/protocol/`
- **License:** MIT, see [MIT License](#mit-license)
- **Used in:** `packages/hardware_web/src/pybricks_cobs.ts`, ported to TypeScript, and the
  message types and RFCOMM service class of `packages/hardware_web/src/drivers/pybricks_serial.ts`

## Material Symbols Rounded

- **Author:** Google
- **Source:** https://fonts.google.com/icons (repository: https://github.com/google/material-design-icons)
- **License:** Apache License 2.0, the same text as [LICENSE](LICENSE)
- **Used in:** `apps/web/src/icons/icons.ts`, section "Material Symbols Rounded"
- **Changes:** none. The SVG path data is copied unchanged.

## Roboto and Roboto Condensed

- **Copyright:** 2011 The Roboto Project Authors (https://github.com/googlefonts/roboto-classic)
- **Source:** Google Fonts (https://fonts.google.com/specimen/Roboto,
  https://fonts.google.com/specimen/Roboto+Condensed), downloaded as served by its stylesheet API
- **License:** SIL Open Font License 1.1, with its full text in
  `apps/web/src/assets/fonts/OFL-roboto.txt` and `OFL-roboto-condensed.txt`
- **Used in:** `apps/web/src/assets/fonts/`, declared in `fonts.css` there
- **Changes:** none. The WOFF2 files are the variable fonts that Google Fonts serves for the
  Latin and Latin Extended subsets.

## Blockly media

- **Author:** Google (Blockly)
- **Source:** the `media` directory of the `blockly` npm package (https://github.com/google/blockly)
- **License:** Apache License 2.0, the same text as [LICENSE](LICENSE)
- **Used in:** `apps/web/public/blockly/media/` (sounds, cursors, and sprites of the program editor)
- **Changes:** none.

## OpenMoji

- **Author:** OpenMoji, the open-source emoji and icon project of HfG Schwäbisch Gmünd
- **Source:** https://openmoji.org (repository: https://github.com/hfg-gmuend/openmoji), the
  `color/svg` files of the emojis 1F98A, 1F418, 1F989, 1F438, 1F41F, 1F41D, 26BD, 1F352, 1F955,
  1F680, 1F697, 26F5, 1F6B2, 2600, 1F3E0 and 1F333
- **License:** Creative Commons Attribution-ShareAlike 4.0 International (CC BY-SA 4.0),
  https://creativecommons.org/licenses/by-sa/4.0/
- **Used in:** `apps/web/src/assets/pictures/`, the pictures of the group members' picture
  passwords. The login dialog credits OpenMoji with links to https://openmoji.org and the license,
  and the printed login cards with both addresses.
- **Changes:** none, apart from the file names.

## EDU Lab's own platform photos

These photos in `packages/platforms/assets/platform_photos/` are EDU Lab's own, Copyright 2026
Christian Schneider, under the Apache License 2.0 like the rest of the lab:

- `movePybricks.jpg`: from the author's own photos of a LEGO model
- `ev3pybricks_screen.png`: a screen of an EV3 running Pybricks, from the author's own photos
- `ev3pybricks.jpg`: `ev3dev.jpg` (from the Open Roberta Lab, see above) combined with
  `ev3pybricks_screen.png`

## Offline IP-to-country database (fetched on build)

- **Source:** `user-country.mmdb` from `sapics/ip-location-db` GitHub Releases
  (https://github.com/sapics/ip-location-db/releases/tag/latest), verified against its published
  SHA-256 checksum; combines public geofeeds, RIR/NRO delegated statistics, Route Views, and
  RIPE RIS into a unified IPv4 + IPv6 MMDB file
- **License:** Public Domain Dedication and License v1.0 (PDDL) for the packaged database; the
  underlying NRO statistics data is licensed under Creative Commons Attribution 4.0 International
  (CC BY 4.0), Copyright Holder: Number Resource Organization (NRO), attribution: https://nro.net
- **Used in:** `@edulab/api` (`apps/api/src/telemetry/geoip.ts`) only, server-side, to turn an
  incoming request IP into a 2-letter country code without retaining the IP address; fetched by
  `apps/api/scripts/fetch_geoip_db.sh` and `apps/api/docker/Dockerfile`
- **Changes:** none.
