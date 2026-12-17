# Supported Robot Platforms

_(Retired platforms dropped from scope: `nao`, `sensebox`, `nxt`, `ev3c4ev3`, the leJOS EV3
`ev3lejosv0` and `ev3lejosv1`, and the Thymio `thymio`.)_

| Family      | Plugin ID(s)                                                   | Group          | Lang / Bin      | Compiler Family  | Config Style  | 2D Sim                  | Primary Transport(s)                      | xNN                     |
| :---------- | :------------------------------------------------------------- | :------------- | :-------------- | :--------------- | :------------ | :---------------------- | :---------------------------------------- | :---------------------- |
| **Mbed**    | `calliope2017NoBlue` (default), `calliope2017`, `calliope2016` | `calliope`     | `cpp` / `hex`   | `mbed-calliope`  | `new-visual`  | Yes (+ `callibot2.svg`) | `webhid-daplink` (or `webusb-daplink`)    | Yes                     |
| **Mbed**    | `calliopev3`                                                   | `calliope`     | `py` / `hex`    | `mbed-hex-merge` | `new-visual`  | Yes (+ `callibot2.svg`) | `webusb-daplink`, `file-download`         | Yes                     |
| **Mbed**    | `microbit`, `microbitv2`                                       | `microbit*`    | `py` / `hex`    | `mbed-hex-merge` | `new-visual`  | Yes                     | `webusb-daplink`, `file-download`         | Yes                     |
| **Mbed**    | `joycar`                                                       | `joycar`       | `py` / `hex`    | `mbed-hex-merge` | `new-visual`  | Yes (multisim)          | `webusb-daplink`, `file-download`         | Yes                     |
| **Arduino** | `uno`, `nano`, `mega`                                          | `arduino`      | `cpp` / `hex`   | `avr`            | `new-visual`  | No                      | `webserial-stk500`, `token-daemon`        | Yes                     |
| **Arduino** | `nano33ble`                                                    | `nano33ble`    | `cpp` / `bin`   | `arm-esp32`      | `new-visual`  | No                      | `webserial-bossa`, `token-daemon`         | Yes                     |
| **Arduino** | `mbot`                                                         | `mbot`         | `cpp` / `hex`   | `avr`            | `port-blocks` | Yes (multisim)          | `webserial-stk500`, `token-daemon`        | Yes                     |
| **Arduino** | `botnroll`                                                     | `botnroll`     | `cpp` / `hex`   | `avr`            | `port-blocks` | No                      | `webserial-stk500`, `token-daemon`        | Yes                     |
| **Arduino** | `bob3`                                                         | `bob3`         | `cpp` / `hex`   | `avr`            | `fixed`       | No                      | `webserial-progbob`, `token-daemon`       | Yes                     |
| **Arduino** | `rob3rta`                                                      | `rob3rta`      | `cpp` / `hex`   | `avr`            | `fixed`       | Yes                     | `webserial-progbob`, `token-daemon`       | Yes                     |
| **Festo**   | `festobionic`, `festobionicflower`                             | `festobionic*` | `cpp` / `bin`   | `arm-esp32`      | `new-visual`  | No                      | `webserial-esptool`, `token-daemon`       | Yes                     |
| **Festo**   | `festobionicv2` _(NEW: Issue #1753)_                           | `festobionic`  | `cpp` / `bin`   | `arm-esp32`      | `new-visual`  | No                      | `webserial-esptool`, `token-daemon`       | Yes                     |
| **EV3**     | `xNN` _(hidden)_                                               | `xNN`          | `py` / `py`     | `none`           | `port-blocks` | Yes (multisim)          | `sim-only`                                | Built in                |
| **EV3**     | `ev3dev`                                                       | `ev3`          | `py` / `py`     | `none`           | `port-blocks` | Yes (multisim)          | `token-daemon`                            | Yes                     |
| **EV3**     | `ev3pybricks`                                                  | `ev3`          | `py` / `mpy`    | `python-mpy`     | `port-blocks` | Yes (multisim)          | `webserial-pybricks`                      | Yes                     |
| **Spike**   | `spikePybricks`                                                | `spike`        | `py` / `mpy`    | `python-mpy`     | `new-visual`  | Yes (multisim)          | `webble-pybricks`                         | Yes                     |
| **Spike**   | `spike` _(SPIKE 3 firmware)_                                   | `spike`        | `py` / `py`     | `none`           | `new-visual`  | Yes (multisim)          | `webserial-repl` (raw REPL)               | Yes                     |
| **Spike**   | `rcj`                                                          | `rcj`          | `json` / `json` | `none`           | `new-visual`  | Yes (multisim)          | `sim-only`                                | Yes                     |
| **Boost**   | `movePybricks`                                                 | `move`         | `py` / `mpy`    | `python-mpy`     | `new-visual`  | Yes (multisim)          | `webble-pybricks`                         | `linear`, whole numbers |
| **Other**   | `mbot2`                                                        | `mbot2`        | `py` / `py`     | `none`           | `new-visual`  | No                      | `webserial-repl`, `token-daemon`          | Yes                     |
| **Other**   | `edisonv2`, `edisonv3`                                         | `edison`       | `py` / `wav`    | `none`           | `fixed`       | Yes (multisim)          | `webaudio-edison` (+ `webusb-daplink` v3) | `linear`, whole numbers |
| **Other**   | `txt4`                                                         | `txt4`         | `py` / `ft`     | `python-zip`     | `new-visual`  | Yes (multisim)          | `token-daemon`                            | Yes                     |
| **Other**   | `robotino`                                                     | `robotino`     | `py` / `py`     | `none`           | `new-visual`  | Yes (omnidrive)         | `token-daemon`                            | Yes                     |
| **Other**   | `wedo`                                                         | `wedo`         | `json` / `json` | `none`           | `new-visual`  | No                      | `webble-wedo`                             | Yes                     |

## Serial monitor

The "Serial monitor" drawer shows what the block "show on Serial Monitor" prints in the simulation
of every robot. On hardware, it shows the output of these links:

- **Pybricks** (EV3, SPIKE, BOOST Move hub) and the **MicroPython REPL** (SPIKE with LEGO firmware,
  mBot 2): the program's output and errors.
- **STK500** (Uno, Nano, mBot, Bot'n Roll): USB serial at 9600 baud after the flash, which resets
  the board once more.
- **DAPLink** (Calliope mini, micro:bit, Joy-Car): the firmware's UART bridge at 115200 baud.
  Firmware without it is reported once in the monitor.

The others send no output to the lab: the token-daemon robots (ev3dev, TXT 4.0, Robotino and the
daemon fallback of the boards above), and Bob3, Rob3rta, Festo, Nano 33 BLE, Edison and WeDo.

## ROB3RTA

- **Programs** compile against EDU Lab's own library (`apps/compiler_workers/libraries/nibo/`,
  shared with BOB3, and `libraries/rob3rta/`; its ADC sampling is nicai-systems' BSD-licensed code) and flash through the ProgBob over WebSerial
  (`webserial-progbob`). Flashing erases the EEPROM, so remembered numbers start from 0 after it,
  but they survive switching the robot off.
- **Sides**: as seen from the front, port 1 sits on the viewer's right: `EYE_1` (head LED), the
  touch pad `EAR_1` and `LED_3` (belly). The simulation's picture shows them so.
- **Simulation**: a stationary board; the touch pads are touched with the pointer, and sliders set
  the temperature and the IR light. IR codes reach no one (receiving returns -1), and the code pad
  reads 0.
- **Code pad**: five solder pads on the back, labelled 1, 2, 4, 8 and 16, give each robot its number
  (0–31): the sum of the bridged pads, so that robots running the same program can tell each
  other apart. Unbridged, the number is 0.
- **No texts, lists or serial output**: as in the legacy lab, the toolbox has none of them; such
  blocks from other robots are marked as unsupported.
- **IR messages** use the vendor firmware's on-air format, so robots with either firmware
  understand each other.

## BOB3 (beta)

BOB3 is the ROB3RTA's predecessor from nicai-systems, flashed through the same ProgBob. It is
shown as beta: everything was built from the legacy lab's code and the vendor's library and checked
in software, but never on a BOB3.

- **What it has**: two RGB eyes (`EYE_1`, `EYE_2`), two white belly LEDs (`LED_3`, `LED_4`, on or
  off), two arms with three touch zones each, the IR sensor (reflected and ambient light), the
  temperature, the code pad, IR messages, and the remembered number. The arms are touch sensors:
  `ARM_1` is touched anywhere, `ARM_1_TOP`, `ARM_1_MIDDLE` and `ARM_1_BOTTOM` in one zone. Legacy
  programs migrate their pin touch blocks (arm and slot) to these ports.
- **Programs** compile against EDU Lab's library (`apps/compiler_workers/libraries/nibo/` and
  `libraries/bob3/`, with nicai-systems' BSD-licensed sampling and pin files for BOB3) for the
  ATmega88 (8 KB flash, 1 KB RAM). The legacy test programs fit in about 6.5 KB; larger ones may
  not. HEX files start with the vendor's BOB3 records.
- **xNN** fits only small networks: a 2-3-1 network with a sensor read takes about 6.1 KB, a
  3-4-2 one 6.7 KB, a 4-6-6-2 one no longer fits. A program that's too large fails to compile with
  "too large".
- **No simulation, no texts, lists or serial output.**

**Unconfirmed until tested on a BOB3:**

- **Sides**: the BOB3 uses the same pins as the ROB3RTA (eyes on PB1/PB2, belly LEDs on PB6/PB7,
  arms on the ADC's L and R channels). On the ROB3RTA, the vendor's port 1 turned out to sit on the
  viewer's left, so EDU Lab swapped it there; the BOB3 gets the same swap, which puts port 1
  (`EYE_1`, `ARM_1`, `LED_3`) on the viewer's right, as on the ROB3RTA. If the BOB3 is wired the
  other way round, eyes, belly LEDs and arms are all swapped.
- **Arm zones**: the vendor's library reports the first of an arm's four channels as zone 1, the
  middle two as zone 2 and the last as zone 3; EDU Lab calls them top, middle and bottom, as the
  legacy lab's block did. Which end of the arm is "top" is unchecked.
- **Chip**: the legacy lab flashed with `avrdude -patmega88` (signature `1E 93 0A`); the ProgBob
  driver also accepts the ATmega88P/PA (`1E 93 0F`) and 88PB (`1E 93 16`), which have the same flash
  and 64-byte pages. The erase and page timing follow the ATmega328PB's, which worked on the
  ROB3RTA.
- **Edition**: the library is built for the SMD BOB3, as the legacy lab's was. The older THT
  edition computes the IR reflection differently and may read it wrongly.
- **Temperature**: converted with the ATmega88's typical 314 mV at 25 °C from its datasheet; the
  ROB3RTA needed a calibration of its own (312 mV).
- **Touch sensitivity, IR messages and the code pad's bit order** are untested, as on the ROB3RTA.

## Neural networks (xNN)

Robots marked "Yes" offer the "+ xNN" button; the `xNN` robot has it built in. The network runs in
the simulation and in the generated Python or C++ (see
[neural_networks.md](neural_networks.md)).

- **Edison**: the robot computes with whole numbers only, so it offers just the `linear`
  activation, and validation asks for whole-number weights and biases; "Random weights and biases"
  draws whole numbers there. Training gives decimals, which need rounding before a run on the robot.
- **AVR boards** (Uno, Nano, mBot, Bot'n Roll, Rob3rta with 2 KB RAM, Bob3 with 1 KB RAM and
  8 KB flash): every neuron, weight and bias is a 4-byte global, so only small networks fit next
  to the program. A network too large fails to compile as too large, which also keeps 256 bytes of
  RAM free for the stack.

## xNN

The `xNN` robot is the EV3 with ev3dev's blocks and code and the neural network always on. As in
the legacy lab, it runs only in the simulation, and it is hidden in `config/platforms.json`: a
`?loadSystem=xNN` link or a migrated legacy xNN program opens it. Its `sim-only` transport lists
`convertTo` robots: the play button explains that it can't run on hardware and offers to open the
program for EV3 (ev3dev) or EV3 (Pybricks), with its configuration, network, simulation start and
name. Blocks the chosen robot lacks (Pybricks: sound files, speech, Bluetooth) stay in the program
and keep it from running until replaced. The other `sim-only` robot, `rcj`, only gets the
explanation.

## Calliope mini, micro:bit and Joy-Car

- The server builds the HEX file: C++ for the Calliope mini 1.x and 2.x, MicroPython for the others.
  It reaches the board over USB (Chrome or Edge), or as a download that the user copies to the
  board's drive.
- **Calliope mini 1.x**: flashed over WebHID, or WebUSB where the browser lacks it. WebUSB needs
  DAPLink interface firmware 0247 or later, which many boards don't have; WebHID was tested with
  0242 and 0253.
- **Calliope mini V3, micro:bit and Joy-Car**: flashed over WebUSB.
- **Calliope mini 2.x**: download only, as its interface chip is a J-Link.

## EV3

- **Pybricks (`ev3pybricks`)**: needs Pybricks firmware 4.1 or later. Programs are compiled to
  `.mpy` in the browser and run over Web Serial, by USB cable or over Bluetooth once the EV3 is
  paired with the computer; the browser's chooser lists both. The back button stops a program.
  The firmware has no speech, sound files or Bluetooth messages, so those blocks are hidden and
  diagnosed, as are the HiTechnic sensors and the compass. Motors need an encoder.
- **IR remote**: on Pybricks and ev3dev, a block reads whether a button of the IR remote is pressed
  on one of its 4 channels (ev3dev through the sensor's `IR-REMOTE` mode, as its runtime has no
  call for it). In the simulation, the robot window has the remote.

## SPIKE Prime

- **Pybricks (`spikePybricks`)**: needs Pybricks firmware 3.2 or later; older firmware is refused
  with a request to update it. Programs are compiled to `.mpy` in the browser and run over Web
  Bluetooth (Chrome or Edge).
- **LEGO firmware (`spike`)**: the generated code uses the modules of the SPIKE 3 firmware. Hubs
  with SPIKE 2 or the Robot Inventor firmware, which the legacy lab generates code for, are refused
  with a request to update them. Programs run in the hub's raw REPL over Web Serial; the connector
  daemon only knows the protocol of SPIKE 2. The colour sensor reads no ambient light.
- Both firmwares offer motor regulation, coasting or braking, the colour channels, the touch force,
  encoder distances, gyro axes, gestures, 5×5 images and animations, the hub light, and encoder and
  gyro resets. The simulation simulates all of them; the robot view has a panel for the hub's
  position and gestures.

## BOOST Move Hub

- **Pybricks (`movePybricks`)**: the LEGO BOOST Move hub with Pybricks firmware 3.2 or later.
  Programs are compiled to `.mpy` in the browser and run over Web Bluetooth (Chrome or Edge).
- **Whole numbers only**: the firmware has no floating point, so the generated code calculates with
  whole numbers (`integersOnly` in the codegen profile): `/` rounds down, the blocks that only
  calculate decimals are not in the toolbox, and decimal constants, roots, trigonometry and the
  like are reported on their block. Random numbers come from a Lehmer generator, as the firmware
  has no `urandom`.
- **Hardware**: motors A and B are built into the hub (they can't be removed from the
  configuration); ports C and D take the interactive motor or the Color & Distance sensor. That
  sensor is a colour sensor whose block also reads its relative distance (`colour-distance`), 0
  (close) to 100 % (far). Motor speeds in percent map to 1200 °/s, which all of the hub's motors
  reach. The hub has one button, which would stop the program, so a program that reads it turns
  that off (the lab still stops it), a light, and an accelerometer for the tilt about x and y and
  gestures (`hub-tilt`), but no display, speaker or gyro.
- **Simulation**: divisions and sensor values round down to whole numbers, as on the hub. The
  sensor's distance reaches 100 % at 10 cm; the gesture panel sets how the hub lies.
- **Presets**: "Boost", the Pybricks starter bot (the hub between two wheels on A and B, the
  Color & Distance sensor on C, a motor on D), and "Move hub", the hub alone.

## mBot

- **Simulation**: the chassis shows the mCore board with its two RGB LEDs, the ultrasonic sensors,
  the line follower and, if configured, the 16 × 8 LED matrix module. The line follower reads a
  left and a right side (slots `1` and `2`), each true while it sees a line; the light sensors (the
  built-in one on port 6 and Me Light Sensors) read the ambient light set with a slider in the robot
  view. Text scrolls through the matrix and images fill its 16 × 8 on/off LEDs. Infrared messages
  are only stand-ins: nothing is sent and receiving returns an empty text.
- **Robot**: the generated C++ uses the Makeblock libraries (`MeMCore.h`) and the legacy
  `NEPODefs.h`. It maps motor speeds of 1–100 % onto the power range in which the motors turn. The server compiles it with avr-gcc 7.3.0 against the Makeblock libraries
  v3.27 and the Arduino AVR core 1.8.8, prebuilt for the ATmega328P. Chromium-based browsers flash
  the HEX over Web Serial through the board's bootloader (STK500v1, 115200 baud); the board then
  runs the program. On Linux the user needs access to the serial port of its CH340 chip. As in
  the legacy lab, the drive blocks' distance and the motor blocks' duration are milliseconds on the
  robot. Images are bitmaps of a byte per column with the top row in bit 7, the LED matrix's font
  order. Brightness 0 to 9 maps to the matrix's 0 (off) to 8.

## Arduino Uno and Nano

- **Parts**: the configuration wires parts to the board's pins: LEDs and RGB LEDs, buzzer, relay,
  servo, stepper (28BYJ-48 with ULN2003), character LCDs (parallel or on an I2C backpack), the
  SSD1306 OLED, and the sensors (keys, light, infrared, temperature, ultrasonic, potentiometer,
  drop, pulse, moisture, humidity, motion, RFID), plus pins read and written by number. The Nano's
  A6 and A7 take analog parts only. There is no simulation.
- **Robot**: the generated C++ uses the legacy `NEPODefs.h` and declares each part under its legacy
  name. The server compiles it with avr-gcc 7.3.0 against the Arduino AVR core 1.8.8 and the
  libraries of the parts (see THIRD_PARTY_NOTICES.md), prebuilt per board. The I2C LCD uses EDU
  Lab's own small driver (`apps/compiler_workers/libraries/lcd_i2c`). Buzzer, servo and infrared
  can't be used together, since they share timers. Chromium-based browsers flash the HEX over Web
  Serial: the Uno through Optiboot at 115200 baud, the Nano through Optiboot or, on older boards,
  ATmegaBOOT at 57600 baud, whichever answers. As in the legacy lab, the program's loop runs in
  `setup()`. The Mega has no compiler pack yet and downloads its source.
