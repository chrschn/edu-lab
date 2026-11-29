import type {
  CodegenFeature,
  ComponentTypeDef,
  ConfigComponentInstance,
  HardwareCatalogue,
  RobotPluginManifest,
} from '@edulab/protocol';
import {
  ALL_STANDARD_BLOCKS,
  COLOUR_PALETTES,
  DATA_TYPES,
  withColourPalette,
} from '../common_blocks.js';
import { builtinType, connectors, singleConnectorType } from '../hardware.js';
import { MOBILE_DIFF_DRIVE_SVG_IDS, SPIKE_SVG_IDS } from '../svg_ids.js';
import { builtinComponent, presetComponent, standardPreset } from '../manifest_builders.js';

/** Motor, sensor and hub component types of SPIKE-like robots, on ports that take every component. */
function lpf2ComponentTypes(): ComponentTypeDef[] {
  return [
    singleConnectorType('MOTOR', 'ACTION', ['lpf2'], { legacyBlockTypes: ['robConf_motor'] }),
    {
      type: 'DIFFERENTIALDRIVE',
      group: 'ACTION',
      legacyBlockTypes: ['robConf_differentialdrive'],
      maxCount: 1,
      slots: [
        { key: 'MOTOR_L', references: 'MOTOR', default: 'A' },
        { key: 'MOTOR_R', references: 'MOTOR', default: 'B' },
      ],
    },
    singleConnectorType('COLOR', 'SENSORS', ['lpf2'], {
      default: 'C',
      legacyBlockTypes: ['robConf_colour'],
    }),
    singleConnectorType('ULTRASONIC', 'SENSORS', ['lpf2'], {
      default: 'D',
      legacyBlockTypes: ['robConf_ultrasonic'],
    }),
    singleConnectorType('TOUCH', 'SENSORS', ['lpf2'], {
      default: 'F',
      legacyBlockTypes: ['robConf_touch'],
    }),
    builtinType('DISPLAY', ['robConf_display']),
    builtinType('BUZZER', ['robConf_buzzer']),
    builtinType('GYRO', ['robConf_gyro']),
    builtinType('RGBLED', ['robConf_rgbled']),
  ];
}

/** Ports A to F take every component; the drive names the ports of two configured motors. */
const SPIKE_HARDWARE: HardwareCatalogue = {
  connectors: [
    ...connectors(['A', 'B', 'C', 'D', 'E', 'F'], (id) => `Port ${id}`, 'port', ['lpf2']),
    {
      id: 'LEFT',
      label: 'Left button',
      labelI18nKey: 'CONNECTOR_KEY_LEFT',
      kind: 'onboard',
      provides: ['key'],
    },
    {
      id: 'RIGHT',
      label: 'Right button',
      labelI18nKey: 'CONNECTOR_KEY_RIGHT',
      kind: 'onboard',
      provides: ['key'],
    },
  ],
  componentTypes: [
    ...lpf2ComponentTypes(),
    {
      type: 'KEYS',
      builtin: true,
      legacyBlockTypes: ['robConf_key'],
      slots: [{ key: 'PORT', requires: ['key'], hidden: true, legacyKeys: ['PIN1'] }],
    },
  ],
};

/** The RoboCupJunior robot has two more ports and an inductive sensor. */
const RCJ_HARDWARE: HardwareCatalogue = {
  connectors: connectors(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'], (id) => `Port ${id}`, 'port', [
    'lpf2',
  ]),
  componentTypes: [
    ...lpf2ComponentTypes(),
    singleConnectorType('INDUCTIVE', 'SENSORS', ['lpf2'], {
      default: 'G',
      legacyBlockTypes: ['robConf_inductive'],
    }),
    builtinType('KEYS'),
  ],
};

const SPIKE_DEFAULT_COMPONENTS: Record<string, ConfigComponentInstance> = {
  A: presetComponent('A', 'ma', 'MOTOR', { PORT: 'A' }, { MOTOR_DRIVE: 'LEFT' }),
  B: presetComponent('B', 'mb', 'MOTOR', { PORT: 'B' }, { MOTOR_DRIVE: 'RIGHT' }),
  _D: presetComponent('_D', 'diff', 'DIFFERENTIALDRIVE', { MOTOR_L: 'A', MOTOR_R: 'B' }),
  C: presetComponent('C', 'sc', 'COLOR', { PORT: 'C' }),
  D: presetComponent('D', 'sd', 'ULTRASONIC', { PORT: 'D' }),
  F: presetComponent('F', 'sf', 'TOUCH', { PORT: 'F' }),
  _M: builtinComponent('_M', 'mat', 'DISPLAY'),
  _B: builtinComponent('_B', 'buz', 'BUZZER'),
  _G: builtinComponent('_G', 'gyr', 'GYRO'),
};

/** The hub's buttons and its light, which the SPIKE blocks call `_R`. */
const SPIKE_HUB_PARTS: Record<string, ConfigComponentInstance> = {
  L: builtinComponent('L', 'key_l', 'KEYS', { PORT: 'LEFT' }),
  R: builtinComponent('R', 'key_r', 'KEYS', { PORT: 'RIGHT' }),
  _R: builtinComponent('_R', 'hub_light', 'RGBLED'),
};

/** RCJ robots have touch keys left and right of their display. */
const RCJ_KEYS: Record<string, ConfigComponentInstance> = {
  LEFT: builtinComponent('LEFT', 'key_left', 'KEYS'),
  RIGHT: builtinComponent('RIGHT', 'key_right', 'KEYS'),
};

/** What both firmwares do beyond the standard blocks. */
const SPIKE_FEATURES: CodegenFeature[] = [
  'motor-regulation',
  'motor-stop-mode',
  'drive-stop-mode',
  'imu-gestures',
  'colour-channels',
  'touch-force',
  'encoder-distance',
  'matrix-images',
  'sensor-resets',
  'type-casts',
];

function buildSpikeManifest(
  id: 'spikePybricks' | 'spike',
  displayName: string,
): RobotPluginManifest {
  const manifest: RobotPluginManifest = {
    id,
    group: 'spike',
    displayName,
    announcement: 'none',
    targetLanguage: 'python',
    codegen: { runtime: id === 'spikePybricks' ? 'pybricks' : 'spike', features: SPIKE_FEATURES },
    sourceExtension: 'py',
    binaryExtension: 'py',
    compilerFamily: 'none',
    configurationStyle: 'new-visual',
    hasSimulation: true,
    supportsMultiSim: true,
    kinematics: 'differential',
    hardwareNotes: [
      'The 5×5 light matrix shows images and text in a single colour, with brightness 0 to 9.',
      'The hub light (RGB LED) shows only the colours of the colour picker; any other colour stays dark.',
    ],
    supportedExtensions: [],
    transports: [
      {
        kind: 'webserial-repl',
        labelI18nKey: 'TRANSPORT_WEBSERIAL_REPL',
        baudRate: 115200,
        usbFilters: [{ vendorId: 0x0694 }],
        rawRepl: true,
        // New in SPIKE 3.
        firmwareModule: 'runloop',
        // Not documented by LEGO.
        battery: { type: 'li-ion', millivolts: "__import__('hub').battery_voltage()" },
        linuxAccessUrl: 'https://github.com/pybricks/pbrick-rules#readme',
        supportsInterrupt: true,
      },
    ],
    // From the critical to the full voltage, as in the Pybricks firmware.
    batteryVoltages: { 'li-ion': { empty: 6, full: 8.19 } },
    chassis: { file: 'spike.svg', ids: SPIKE_SVG_IDS },
    robotView: {
      file: 'spike.svg',
      name: 'LEGO Education SPIKE Prime',
      matrix: {
        elementId: 'matrix',
        rows: 5,
        columns: 5,
        dimmable: true,
        colors: [
          '#ffeba0',
          '#ffe896',
          '#ffe58c',
          '#ffe282',
          '#ffdf78',
          '#ffdc6e',
          '#ffd964',
          '#ffd65a',
          '#ffd250',
        ],
      },
      keys: [
        { ports: ['L'], elementId: 'left' },
        { ports: ['R'], elementId: 'right' },
      ],
      leds: [{ port: '_R', elementId: 'rgbLed' }],
    },
    customCategories: [],
    hardware: SPIKE_HARDWARE,
    programmingBlocks: withColourPalette(ALL_STANDARD_BLOCKS, COLOUR_PALETTES.spike),
    dataTypes: DATA_TYPES.withImage,
    presetConfigurations: [
      standardPreset(
        id,
        { ...SPIKE_DEFAULT_COMPONENTS, ...SPIKE_HUB_PARTS },
        // As in the legacy lab's default configuration.
        { wheelDiameterCm: 5.6, trackWidthCm: 11.5 },
      ),
    ],
  };

  if (id === 'spike') return manifest;
  // Pybricks programs are compiled to MicroPython bytecode and sent over Bluetooth.
  return {
    ...manifest,
    binaryExtension: 'mpy',
    compilerFamily: 'python-mpy',
    transports: [
      {
        kind: 'webble-pybricks',
        labelI18nKey: 'TRANSPORT_WEBBLE_PYBRICKS',
        bleServiceUuids: ['c5f50001-8280-46da-89f4-6d8051e4aeef'],
        supportsInterrupt: true,
      },
    ],
  };
}

export const SPIKE_PLATFORMS: RobotPluginManifest[] = [
  buildSpikeManifest('spikePybricks', 'LEGO Education SPIKE Prime (Pybricks BLE)'),
  buildSpikeManifest('spike', 'LEGO Education SPIKE Prime / Robot Inventor'),
  {
    id: 'rcj',
    group: 'rcj',
    displayName: 'RoboCupJunior Soccer Simulator',
    announcement: 'none',
    targetLanguage: 'json',
    codegen: { runtime: 'stack-machine', features: ['type-casts'] },
    sourceExtension: 'json',
    binaryExtension: 'json',
    compilerFamily: 'none',
    configurationStyle: 'new-visual',
    hasSimulation: true,
    supportsMultiSim: true,
    kinematics: 'differential',
    supportedExtensions: [],
    transports: [
      {
        kind: 'sim-only',
        labelI18nKey: 'TRANSPORT_SIM_ONLY',
      },
    ],
    chassis: { file: 'mobile_diff_drive.svg', ids: MOBILE_DIFF_DRIVE_SVG_IDS },
    robotView: {
      file: 'rcj.svg',
      name: 'RoboCupJunior Soccer',
      display: { elementId: 'display', lineHeight: 20 },
      keys: [
        { ports: ['LEFT'], elementId: 'left' },
        { ports: ['RIGHT'], elementId: 'right' },
      ],
    },
    customCategories: [],
    hardware: RCJ_HARDWARE,
    programmingBlocks: withColourPalette(ALL_STANDARD_BLOCKS, COLOUR_PALETTES.rcj),
    dataTypes: DATA_TYPES.standard,
    presetConfigurations: [
      standardPreset(
        'rcj',
        { ...SPIKE_DEFAULT_COMPONENTS, ...RCJ_KEYS },
        { wheelDiameterCm: 5.6, trackWidthCm: 12.0 },
      ),
    ],
  },
];
