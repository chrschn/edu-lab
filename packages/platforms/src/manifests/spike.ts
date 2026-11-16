import type {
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
import { MOBILE_DIFF_DRIVE_SVG_IDS } from '../svg_ids.js';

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
  A: {
    id: 'ma',
    name: 'A',
    componentType: 'MOTOR',
    isBuiltin: false,
    connections: { PORT: 'A' },
    properties: { MOTOR_DRIVE: 'LEFT' },
  },
  B: {
    id: 'mb',
    name: 'B',
    componentType: 'MOTOR',
    isBuiltin: false,
    connections: { PORT: 'B' },
    properties: { MOTOR_DRIVE: 'RIGHT' },
  },
  _D: {
    id: 'diff',
    name: '_D',
    componentType: 'DIFFERENTIALDRIVE',
    isBuiltin: false,
    connections: { MOTOR_L: 'A', MOTOR_R: 'B' },
    properties: {},
  },
  C: {
    id: 'sc',
    name: 'C',
    componentType: 'COLOR',
    isBuiltin: false,
    connections: { PORT: 'C' },
    properties: {},
  },
  D: {
    id: 'sd',
    name: 'D',
    componentType: 'ULTRASONIC',
    isBuiltin: false,
    connections: { PORT: 'D' },
    properties: {},
  },
  F: {
    id: 'sf',
    name: 'F',
    componentType: 'TOUCH',
    isBuiltin: false,
    connections: { PORT: 'F' },
    properties: {},
  },
  _M: {
    id: 'mat',
    name: '_M',
    componentType: 'DISPLAY',
    isBuiltin: true,
    connections: {},
    properties: {},
  },
  _B: {
    id: 'buz',
    name: '_B',
    componentType: 'BUZZER',
    isBuiltin: true,
    connections: {},
    properties: {},
  },
  _G: {
    id: 'gyr',
    name: '_G',
    componentType: 'GYRO',
    isBuiltin: true,
    connections: {},
    properties: {},
  },
};

const SPIKE_HUB_KEYS: Record<string, ConfigComponentInstance> = {
  L: {
    id: 'key_l',
    name: 'L',
    componentType: 'KEYS',
    isBuiltin: true,
    connections: { PORT: 'LEFT' },
    properties: {},
  },
  R: {
    id: 'key_r',
    name: 'R',
    componentType: 'KEYS',
    isBuiltin: true,
    connections: { PORT: 'RIGHT' },
    properties: {},
  },
};

/** RCJ robots have touch keys left and right of their display. */
const RCJ_KEYS: Record<string, ConfigComponentInstance> = {
  LEFT: {
    id: 'key_left',
    name: 'LEFT',
    componentType: 'KEYS',
    isBuiltin: true,
    connections: {},
    properties: {},
  },
  RIGHT: {
    id: 'key_right',
    name: 'RIGHT',
    componentType: 'KEYS',
    isBuiltin: true,
    connections: {},
    properties: {},
  },
};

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
    codegen: { runtime: id === 'spikePybricks' ? 'pybricks' : 'spike' },
    sourceExtension: 'py',
    binaryExtension: 'py',
    compilerFamily: 'none',
    configurationStyle: 'new-visual',
    hasSimulation: true,
    supportsMultiSim: true,
    kinematics: 'differential',
    supportedExtensions: [],
    transports: [
      {
        kind: 'webserial-repl',
        labelI18nKey: 'TRANSPORT_WEBSERIAL_REPL',
        baudRate: 115200,
        usbFilters: [{ vendorId: 0x0694 }],
      },
      {
        kind: 'token-daemon',
        labelI18nKey: 'TRANSPORT_TOKEN_DAEMON',
      },
    ],
    chassis: { file: 'mobile_diff_drive.svg', ids: MOBILE_DIFF_DRIVE_SVG_IDS },
    robotView: {
      file: 'spike.svg',
      name: 'LEGO Education SPIKE Prime',
      matrix: {
        elementId: 'matrix',
        rows: 5,
        columns: 5,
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
    },
    customCategories: [],
    configBlocks: [
      'robConf_differentialdrive',
      'robConf_motor',
      'robConf_colour',
      'robConf_ultrasonic',
      'robConf_touch',
      'robConf_gyro',
      'robConf_key',
      'robConf_display',
      'robConf_buzzer',
      'robConf_rgbled',
    ],
    hardware: SPIKE_HARDWARE,
    programmingBlocks: withColourPalette(ALL_STANDARD_BLOCKS, COLOUR_PALETTES.spike),
    dataTypes: DATA_TYPES.withImage,
    presetConfigurations: [
      {
        id: 'standard',
        name: 'Standard',
        nameI18nKey: 'PRESET_STANDARD',
        isDefault: true,
        configuration: {
          robot: id,
          presetId: 'standard',
          wheelDiameterCm: 5.6,
          trackWidthCm: 12.0,
          components: { ...SPIKE_DEFAULT_COMPONENTS, ...SPIKE_HUB_KEYS },
        },
      },
    ],
  };

  if (id === 'spikePybricks') {
    manifest.binaryExtension = 'mpy';
    manifest.compilerFamily = 'python-mpy';
    manifest.transports = [
      {
        kind: 'webble-pybricks',
        labelI18nKey: 'TRANSPORT_WEBBLE_PYBRICKS',
        bleServiceUuids: ['c5f50001-8280-46da-89f4-6d8051e4aeef'],
        supportsInterrupt: true,
      },
    ];
  }
  return manifest;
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
    codegen: { runtime: 'stack-machine' },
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
    configBlocks: [
      'robConf_differentialdrive',
      'robConf_motor',
      'robConf_colour',
      'robConf_ultrasonic',
      'robConf_infrared',
      'robConf_compass',
    ],
    hardware: RCJ_HARDWARE,
    programmingBlocks: withColourPalette(ALL_STANDARD_BLOCKS, COLOUR_PALETTES.rcj),
    dataTypes: DATA_TYPES.standard,
    presetConfigurations: [
      {
        id: 'standard',
        name: 'Standard',
        nameI18nKey: 'PRESET_STANDARD',
        isDefault: true,
        configuration: {
          robot: 'rcj',
          presetId: 'standard',
          wheelDiameterCm: 5.6,
          trackWidthCm: 12.0,
          components: { ...SPIKE_DEFAULT_COMPONENTS, ...RCJ_KEYS },
        },
      },
    ],
  },
];
