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
import {
  TRANSPORTS,
  builtinComponent,
  presetComponent,
  standardPreset,
} from '../manifest_builders.js';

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
  '1': presetComponent('1', 's1', 'TOUCH', { PORT: '1' }),
  '2': presetComponent('2', 's2', 'GYRO', { PORT: '2' }),
  '3': presetComponent('3', 's3', 'COLOR', { PORT: '3' }),
  '4': presetComponent('4', 's4', 'ULTRASONIC', { PORT: '4' }),
  B: presetComponent(
    'B',
    'mb',
    'MOTOR',
    { PORT: 'B' },
    { MOTOR_DRIVE: 'RIGHT', MOTOR_REGULATION: 'TRUE' },
  ),
  C: presetComponent(
    'C',
    'mc',
    'MOTOR',
    { PORT: 'C' },
    { MOTOR_DRIVE: 'LEFT', MOTOR_REGULATION: 'TRUE' },
  ),
  _D: builtinComponent('_D', 'ev3_disp', 'DISPLAY'),
  _B: builtinComponent('_B', 'ev3_spk', 'SPEAKER'),
  _L: builtinComponent('_L', 'ev3_led', 'BRICKLIGHT'),
  ENTER: builtinComponent('ENTER', 'ev3_key_enter', 'KEYS'),
  UP: builtinComponent('UP', 'ev3_key_up', 'KEYS'),
  DOWN: builtinComponent('DOWN', 'ev3_key_down', 'KEYS'),
  LEFT: builtinComponent('LEFT', 'ev3_key_left', 'KEYS'),
  RIGHT: builtinComponent('RIGHT', 'ev3_key_right', 'KEYS'),
  ESCAPE: builtinComponent('ESCAPE', 'ev3_key_escape', 'KEYS'),
};

const EV3_CONFIG_BLOCKS = [
  'robBrick_EV3-Brick',
  'robBrick_touch',
  'robBrick_colour',
  'robBrick_ultrasonic',
  'robBrick_infrared',
  'robBrick_gyro',
  'robBrick_motor_big',
  'robBrick_motor_middle',
];

/** How ev3dev (Python) and xNN (with neural networks, without a medium motor) differ. */
const EV3_VARIANTS: Record<'ev3lejosv1' | 'ev3dev' | 'xNN', Partial<RobotPluginManifest>> = {
  ev3lejosv1: {},
  ev3dev: {
    targetLanguage: 'python',
    codegen: { runtime: 'ev3dev', features: ['volume'] },
    sourceExtension: 'py',
    binaryExtension: 'py',
    compilerFamily: 'none',
  },
  xNN: {
    group: 'xNN',
    builtinExtensions: ['nn'],
    configBlocks: EV3_CONFIG_BLOCKS.filter((block) => block !== 'robBrick_motor_middle'),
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
    codegen: { runtime: 'lejos' },
    sourceExtension: 'java',
    binaryExtension: 'jar',
    compilerFamily: 'ev3-lejos',
    configurationStyle: 'port-blocks',
    hasSimulation: true,
    supportsMultiSim: true,
    kinematics: 'differential',
    supportedExtensions: ['nn'],
    transports: [TRANSPORTS.tokenDaemon],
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
    configBlocks: EV3_CONFIG_BLOCKS,
    hardware: EV3_HARDWARE,
    programmingBlocks: withColourPalette(ALL_STANDARD_BLOCKS, COLOUR_PALETTES.ev3),
    dataTypes: DATA_TYPES.standard,
    presetConfigurations: [
      standardPreset(id, EV3_DEFAULT_COMPONENTS, { wheelDiameterCm: 5.6, trackWidthCm: 18.0 }),
    ],
  };

  return { ...manifest, ...EV3_VARIANTS[id] };
}

export const EV3_PLATFORMS: RobotPluginManifest[] = [
  buildEv3Manifest('ev3lejosv1', 'LEGO Mindstorms EV3 (LeJOS 0.9.1)'),
  buildEv3Manifest('ev3dev', 'LEGO Mindstorms EV3 (ev3dev Python)'),
  buildEv3Manifest('xNN', 'xNN (Neural Networks & EV3 Simulator)'),
];
