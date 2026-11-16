import type {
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
import { EV3_SVG_IDS } from '../svg_ids.js';

/** Sensor ports 1 to 4 take only sensors, motor ports A to D only motors. */
const EV3_HARDWARE: HardwareCatalogue = {
  connectors: [
    ...connectors(
      ['1', '2', '3', '4'],
      (id) => `Sensor ${id}`,
      'port',
      ['sensor'],
      (id) => `S${id}`,
    ),
    ...connectors(
      ['A', 'B', 'C', 'D'],
      (id) => `Motor ${id}`,
      'port',
      ['motor'],
      (id) => `M${id}`,
    ),
  ],
  componentTypes: [
    singleConnectorType('TOUCH', 'SENSORS', ['sensor'], { legacyBlockTypes: ['robBrick_touch'] }),
    singleConnectorType('COLOR', 'SENSORS', ['sensor'], { legacyBlockTypes: ['robBrick_colour'] }),
    singleConnectorType('ULTRASONIC', 'SENSORS', ['sensor'], {
      legacyBlockTypes: ['robBrick_ultrasonic'],
    }),
    singleConnectorType('INFRARED', 'SENSORS', ['sensor'], {
      legacyBlockTypes: ['robBrick_infrared'],
    }),
    singleConnectorType('GYRO', 'SENSORS', ['sensor'], { legacyBlockTypes: ['robBrick_gyro'] }),
    singleConnectorType('SOUND', 'SENSORS', ['sensor'], { legacyBlockTypes: ['robBrick_sound'] }),
    singleConnectorType('COMPASS', 'SENSORS', ['sensor'], {
      legacyBlockTypes: ['robBrick_compass'],
    }),
    singleConnectorType('MOTOR', 'ACTION', ['motor'], {
      legacyBlockTypes: ['robBrick_motor_big', 'robBrick_motor_middle'],
    }),
    builtinType('DISPLAY'),
    builtinType('SPEAKER'),
    builtinType('BRICKLIGHT'),
    builtinType('KEYS'),
  ],
};

const EV3_DEFAULT_COMPONENTS: Record<string, ConfigComponentInstance> = {
  '1': {
    id: 's1',
    name: '1',
    componentType: 'TOUCH',
    isBuiltin: false,
    connections: { PORT: '1' },
    properties: {},
  },
  '2': {
    id: 's2',
    name: '2',
    componentType: 'GYRO',
    isBuiltin: false,
    connections: { PORT: '2' },
    properties: {},
  },
  '3': {
    id: 's3',
    name: '3',
    componentType: 'COLOR',
    isBuiltin: false,
    connections: { PORT: '3' },
    properties: {},
  },
  '4': {
    id: 's4',
    name: '4',
    componentType: 'ULTRASONIC',
    isBuiltin: false,
    connections: { PORT: '4' },
    properties: {},
  },
  B: {
    id: 'mb',
    name: 'B',
    componentType: 'MOTOR',
    isBuiltin: false,
    connections: { PORT: 'B' },
    properties: { MOTOR_DRIVE: 'RIGHT', MOTOR_REGULATION: 'TRUE' },
  },
  C: {
    id: 'mc',
    name: 'C',
    componentType: 'MOTOR',
    isBuiltin: false,
    connections: { PORT: 'C' },
    properties: { MOTOR_DRIVE: 'LEFT', MOTOR_REGULATION: 'TRUE' },
  },
  _D: {
    id: 'ev3_disp',
    name: '_D',
    componentType: 'DISPLAY',
    isBuiltin: true,
    connections: {},
    properties: {},
  },
  _B: {
    id: 'ev3_spk',
    name: '_B',
    componentType: 'SPEAKER',
    isBuiltin: true,
    connections: {},
    properties: {},
  },
  _L: {
    id: 'ev3_led',
    name: '_L',
    componentType: 'BRICKLIGHT',
    isBuiltin: true,
    connections: {},
    properties: {},
  },
  ENTER: {
    id: 'ev3_key_enter',
    name: 'ENTER',
    componentType: 'KEYS',
    isBuiltin: true,
    connections: {},
    properties: {},
  },
  UP: {
    id: 'ev3_key_up',
    name: 'UP',
    componentType: 'KEYS',
    isBuiltin: true,
    connections: {},
    properties: {},
  },
  DOWN: {
    id: 'ev3_key_down',
    name: 'DOWN',
    componentType: 'KEYS',
    isBuiltin: true,
    connections: {},
    properties: {},
  },
  LEFT: {
    id: 'ev3_key_left',
    name: 'LEFT',
    componentType: 'KEYS',
    isBuiltin: true,
    connections: {},
    properties: {},
  },
  RIGHT: {
    id: 'ev3_key_right',
    name: 'RIGHT',
    componentType: 'KEYS',
    isBuiltin: true,
    connections: {},
    properties: {},
  },
  ESCAPE: {
    id: 'ev3_key_escape',
    name: 'ESCAPE',
    componentType: 'KEYS',
    isBuiltin: true,
    connections: {},
    properties: {},
  },
};

function buildEv3Manifest(
  id: 'ev3lejosv1' | 'ev3dev' | 'xNN',
  displayName: string,
): RobotPluginManifest {
  const manifest: RobotPluginManifest = {
    id,
    group: 'ev3',
    displayName,
    announcement: 'none',
    targetLanguage: 'java',
    codegen: id === 'ev3dev' ? { runtime: 'ev3dev', features: ['volume'] } : { runtime: 'lejos' },
    sourceExtension: 'java',
    binaryExtension: 'jar',
    compilerFamily: 'ev3-lejos',
    configurationStyle: 'port-blocks',
    hasSimulation: true,
    supportsMultiSim: true,
    kinematics: 'differential',
    supportedExtensions: ['nn'],
    transports: [
      {
        kind: 'token-daemon',
        labelI18nKey: 'TRANSPORT_TOKEN_DAEMON',
      },
    ],
    chassis: { file: 'ev3.svg', ids: EV3_SVG_IDS },
    robotView: {
      file: 'ev3.svg',
      name: 'LEGO Mindstorms EV3',
      display: { elementId: 'display', lineHeight: 16 },
      leds: [{ port: '_L', elementId: 'led' }],
      keys: [
        { ports: ['ESCAPE'], elementId: 'escape' },
        { ports: ['UP'], elementId: 'up' },
        { ports: ['LEFT'], elementId: 'left' },
        { ports: ['ENTER'], elementId: 'enter' },
        { ports: ['RIGHT'], elementId: 'right' },
        { ports: ['DOWN'], elementId: 'down' },
      ],
    },
    customCategories: [],
    configBlocks: [
      'robBrick_EV3-Brick',
      'robBrick_touch',
      'robBrick_colour',
      'robBrick_ultrasonic',
      'robBrick_infrared',
      'robBrick_gyro',
      'robBrick_motor_big',
      'robBrick_motor_middle',
    ],
    hardware: EV3_HARDWARE,
    programmingBlocks: withColourPalette(ALL_STANDARD_BLOCKS, COLOUR_PALETTES.ev3),
    dataTypes: DATA_TYPES.standard,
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
          trackWidthCm: 18.0,
          components: EV3_DEFAULT_COMPONENTS,
        },
      },
    ],
  };

  switch (id) {
    case 'ev3dev':
      manifest.targetLanguage = 'python';
      manifest.sourceExtension = 'py';
      manifest.binaryExtension = 'py';
      manifest.compilerFamily = 'none';
      break;
    case 'xNN':
      manifest.group = 'xNN';
      manifest.builtinExtensions = ['nn'];
      manifest.configBlocks = manifest.configBlocks.filter(
        (block) => block !== 'robBrick_motor_middle',
      );
      break;
  }
  return manifest;
}

export const EV3_PLATFORMS: RobotPluginManifest[] = [
  buildEv3Manifest('ev3lejosv1', 'LEGO Mindstorms EV3 (LeJOS 0.9.1)'),
  buildEv3Manifest('ev3dev', 'LEGO Mindstorms EV3 (ev3dev Python)'),
  buildEv3Manifest('xNN', 'xNN (Neural Networks & EV3 Simulator)'),
];
