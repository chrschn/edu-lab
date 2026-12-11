import type {
  Capability,
  ComponentType,
  ComponentTypeDef,
  ConnectionKey,
  Connector,
  HardwareCatalogue,
  RobotPluginManifest,
  StandardCategory,
  TransportDescriptor,
} from '@edulab/protocol';
import { ATMEGABOOT_ATMEGA328P, OPTIBOOT_ATMEGA328P } from '../avr_targets.js';
import { ALL_STANDARD_BLOCKS, DATA_TYPES } from '../common_blocks.js';
import { builtinType } from '../hardware.js';
import {
  TRANSPORTS,
  builtinComponent,
  presetComponent,
  standardPreset,
} from '../manifest_builders.js';

type ArduinoBoard = 'uno' | 'nano' | 'mega' | 'nano33ble';

function range(from: number, to: number): number[] {
  return Array.from({ length: to - from + 1 }, (_, i) => from + i);
}

/** Digital pins, analog pins and PWM pins of each board. */
const ARDUINO_PINS: Record<ArduinoBoard, { digital: number; analog: number; pwm: number[] }> = {
  uno: { digital: 13, analog: 5, pwm: [3, 5, 6, 9, 10, 11] },
  nano: { digital: 13, analog: 7, pwm: [3, 5, 6, 9, 10, 11] },
  nano33ble: { digital: 13, analog: 7, pwm: [3, 5, 6, 9, 10, 11] },
  mega: { digital: 53, analog: 15, pwm: [...range(2, 13), 44, 45, 46] },
};

function arduinoConnectors(board: ArduinoBoard): Connector[] {
  const { digital, analog, pwm } = ARDUINO_PINS[board];
  // The Nanos label their digital pins with a D, the others with the bare number.
  const prefix = board === 'uno' || board === 'mega' ? '' : 'D';
  return [
    ...range(0, digital).map(
      (n): Connector => ({
        id: String(n),
        label: `${prefix}${n}`,
        kind: 'pin',
        provides: pwm.includes(n) ? ['digital', 'pwm'] : ['digital'],
      }),
    ),
    ...range(0, analog).map(
      (n): Connector => ({
        id: `A${n}`,
        label: `A${n}`,
        kind: 'pin',
        // A6 and A7 of the ATmega328P in the Nano are inputs to the ADC only.
        provides: board === 'nano' && n >= 6 ? ['analog'] : ['digital', 'analog'],
      }),
    ),
    {
      id: 'LED_BUILTIN',
      label: 'Built-in LED',
      labelI18nKey: 'CONNECTOR_LED_BUILTIN',
      kind: 'onboard',
      provides: ['led-builtin'],
      shared: true,
    },
  ];
}

/** A component on named pins, as `[slot key, legacy field, default pin]`; `''` for none. */
function pinType(
  type: ComponentType,
  group: StandardCategory,
  requires: Capability[],
  slots: Array<[ConnectionKey, string | undefined, string]>,
  legacyBlockTypes: string[],
): ComponentTypeDef {
  return {
    type,
    group,
    legacyBlockTypes,
    slots: slots.map(([key, legacyKey, def]) => ({
      key,
      requires,
      default: def || undefined,
      legacyKeys: legacyKey ? [legacyKey] : undefined,
    })),
  };
}

/** The external components of the legacy Arduino configuration, and the I2C displays. */
function arduinoComponentTypes(): ComponentTypeDef[] {
  const digital: Capability[] = ['digital'];
  const analog: Capability[] = ['analog'];
  const led: Capability[] = ['digital', 'led-builtin'];
  return [
    pinType('LED', 'ACTION', led, [['PORT', 'INPUT', 'LED_BUILTIN']], ['robConf_led']),
    pinType(
      'RGBLED',
      'ACTION',
      led,
      [
        ['RED', undefined, '5'],
        ['GREEN', undefined, '6'],
        ['BLUE', undefined, '3'],
      ],
      ['robConf_rgbled'],
    ),
    pinType('BUZZER', 'ACTION', digital, [['PORT', '+', '5']], ['robConf_buzzer']),
    pinType('RELAY', 'ACTION', digital, [['PORT', 'IN', '6']], ['robConf_relay']),
    pinType('SERVO', 'ACTION', digital, [['PORT', 'PULSE', '8']], ['robConf_servo']),
    pinType(
      'STEPMOTOR',
      'ACTION',
      digital,
      [
        ['IN1', undefined, '6'],
        ['IN2', undefined, '5'],
        ['IN3', undefined, '4'],
        ['IN4', undefined, '3'],
      ],
      ['robConf_stepmotor'],
    ),
    pinType(
      'LCD',
      'ACTION',
      digital,
      [
        ['RS', undefined, '12'],
        ['E', undefined, '11'],
        ['D4', undefined, '5'],
        ['D5', undefined, '4'],
        ['D6', undefined, '3'],
        ['D7', undefined, '2'],
      ],
      ['robConf_lcd'],
    ),
    // I2C displays sit on the bus at A4 and A5.
    { type: 'LCDI2C', group: 'ACTION', legacyBlockTypes: ['robConf_lcdi2c'], slots: [] },
    {
      type: 'OLEDSSD1306I2C',
      group: 'ACTION',
      legacyBlockTypes: ['robConf_oledssd1306i2c'],
      slots: [],
    },
    // Legacy names: DIGITALIN and ANALOGIN write a pin, DIGITALOUT and ANALOGOUT read one.
    pinType('DIGITALIN', 'ACTION', digital, [['PORT', 'INPUT', '']], ['robConf_digitalin']),
    pinType('ANALOGIN', 'ACTION', ['pwm'], [['PORT', 'INPUT', '']], ['robConf_analogin']),
    pinType('KEYS', 'SENSORS', digital, [['PORT', 'PIN1', '2']], ['robConf_key']),
    pinType('LIGHT', 'SENSORS', analog, [['PORT', 'OUTPUT', 'A0']], ['robConf_light']),
    pinType('INFRARED', 'SENSORS', digital, [['PORT', 'OUTPUT', '11']], ['robConf_infrared']),
    pinType('TEMPERATURE', 'SENSORS', analog, [['PORT', 'OUTPUT', 'A0']], ['robConf_temperature']),
    pinType(
      'ULTRASONIC',
      'SENSORS',
      digital,
      [
        ['TRIG', undefined, '7'],
        ['ECHO', undefined, '6'],
      ],
      ['robConf_ultrasonic'],
    ),
    pinType(
      'POTENTIOMETER',
      'SENSORS',
      analog,
      [['PORT', 'OUTPUT', 'A0']],
      ['robConf_potentiometer'],
    ),
    pinType('DROP', 'SENSORS', analog, [['PORT', 'S', 'A0']], ['robConf_drop', 'robConf_Drop']),
    pinType('PULSE', 'SENSORS', analog, [['PORT', 'S', 'A0']], ['robConf_pulse']),
    pinType('MOISTURE', 'SENSORS', analog, [['PORT', 'S', 'A0']], ['robConf_moisture']),
    pinType('HUMIDITY', 'SENSORS', digital, [['PORT', 'OUTPUT', '2']], ['robConf_humidity']),
    pinType('MOTION', 'SENSORS', digital, [['PORT', 'OUTPUT', '7']], ['robConf_motion']),
    pinType(
      'RFID',
      'SENSORS',
      digital,
      [
        ['RST', undefined, '9'],
        ['SDA', undefined, '10'],
      ],
      ['robConf_rfid'],
    ),
    pinType('DIGITALOUT', 'SENSORS', digital, [['PORT', 'OUTPUT', '']], ['robConf_digitalout']),
    pinType('ANALOGOUT', 'SENSORS', analog, [['PORT', 'OUTPUT', '']], ['robConf_analogout']),
  ];
}

function arduinoHardware(board: ArduinoBoard): HardwareCatalogue {
  const componentTypes = arduinoComponentTypes();
  if (board === 'nano33ble') {
    // The sensors of the Nano 33 BLE Sense are on the board.
    componentTypes.push(
      builtinType('LSM9DS1', ['robConf_lsm9ds1']),
      builtinType('APDS9960', ['robConf_apds9960']),
      builtinType('LPS22HB', ['robConf_lps22hb']),
      builtinType('HTS221', ['robConf_hts221']),
    );
  }
  return {
    connectors: arduinoConnectors(board),
    componentTypes,
    // These share timer 2 on the ATmega328P.
    conflicts: board === 'uno' || board === 'nano' ? [['BUZZER', 'SERVO', 'INFRARED']] : undefined,
  };
}

/** The USB serial chips of genuine Arduinos and of clones: Arduino, CH340 and FTDI. */
const ARDUINO_USB_FILTERS = [
  { vendorId: 0x2341 },
  { vendorId: 0x2a03 },
  { vendorId: 0x1a86 },
  { vendorId: 0x0403 },
];

/** The bootloaders of each AVR Arduino; the boards without one aren't flashed in the browser yet. */
const AVR_BOARDS: Record<
  'uno' | 'nano' | 'mega',
  Pick<TransportDescriptor, 'baudRate' | 'boardFqbn' | 'usbFilters' | 'stk500'>
> = {
  uno: {
    boardFqbn: 'arduino:avr:uno',
    usbFilters: ARDUINO_USB_FILTERS,
    stk500: [OPTIBOOT_ATMEGA328P],
  },
  // Nanos are sold with either bootloader; a program too large for the older one is refused when
  // the board answers with it.
  nano: {
    boardFqbn: 'arduino:avr:nano',
    usbFilters: ARDUINO_USB_FILTERS,
    stk500: [OPTIBOOT_ATMEGA328P, ATMEGABOOT_ATMEGA328P],
  },
  mega: { baudRate: 115200, boardFqbn: 'arduino:avr:mega' },
};

function buildArduinoAvrManifest(
  id: 'uno' | 'nano' | 'mega',
  displayName: string,
): RobotPluginManifest {
  const stk500: TransportDescriptor = {
    kind: 'webserial-stk500',
    labelI18nKey: 'TRANSPORT_WEBSERIAL_STK500',
    ...AVR_BOARDS[id],
  };
  const manifest: RobotPluginManifest = {
    id,
    group: 'arduino',
    displayName,
    announcement: 'none',
    targetLanguage: 'cpp',
    codegen: { runtime: 'arduino', features: ['wired-parts'] },
    sourceExtension: 'cpp',
    binaryExtension: 'hex',
    compilerFamily: 'avr',
    configurationStyle: 'new-visual',
    hasSimulation: false,
    supportsMultiSim: false,
    kinematics: 'none',
    supportedExtensions: ['nn'],
    transports: [stk500, TRANSPORTS.tokenDaemon],
    customCategories: [],
    hardware: arduinoHardware(id),
    programmingBlocks: ALL_STANDARD_BLOCKS,
    dataTypes: DATA_TYPES.standard,
    presetConfigurations: [
      standardPreset(id, {
        L: presetComponent('L', 'builtin_led', 'LED', { PORT: '13' }),
      }),
    ],
  };

  return manifest;
}

export const ARDUINO_PLATFORMS: RobotPluginManifest[] = [
  buildArduinoAvrManifest('uno', 'Arduino Uno'),
  buildArduinoAvrManifest('nano', 'Arduino Nano'),
  buildArduinoAvrManifest('mega', 'Arduino Mega 2560'),
  {
    id: 'nano33ble',
    group: 'nano33ble',
    displayName: 'Arduino Nano 33 BLE',
    announcement: 'none',
    targetLanguage: 'cpp',
    codegen: { runtime: 'arduino', features: ['wired-parts'] },
    sourceExtension: 'cpp',
    binaryExtension: 'bin',
    compilerFamily: 'arm-esp32',
    configurationStyle: 'new-visual',
    hasSimulation: false,
    supportsMultiSim: false,
    kinematics: 'none',
    supportedExtensions: ['nn'],
    transports: [
      {
        kind: 'webserial-bossa',
        labelI18nKey: 'TRANSPORT_WEBSERIAL_BOSSA',
        baudRate: 115200,
        boardFqbn: 'arduino:mbed_nano:nano33ble',
      },
      TRANSPORTS.tokenDaemon,
    ],
    customCategories: [],
    hardware: arduinoHardware('nano33ble'),
    programmingBlocks: ALL_STANDARD_BLOCKS,
    dataTypes: DATA_TYPES.standard,
    presetConfigurations: [
      standardPreset('nano33ble', {
        L: builtinComponent('L', 'builtin_led', 'LED', { PORT: '13' }),
      }),
    ],
  },
];
