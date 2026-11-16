import type { HardwareCatalogue, RobotPluginManifest } from '@edulab/protocol';
import { ALL_STANDARD_BLOCKS, DATA_TYPES } from '../common_blocks.js';
import { MOBILE_DIFF_DRIVE_SVG_IDS } from '../svg_ids.js';
import { builtinType, connectors, singleConnectorType } from '../hardware.js';
import {
  TRANSPORTS,
  builtinComponent,
  presetComponent,
  standardPreset,
} from '../manifest_builders.js';

/** Ports 1 to 4 take every mBot module, motor ports M1 and M2 only motors. */
const MBOT_HARDWARE: HardwareCatalogue = {
  connectors: [
    ...connectors(
      ['1', '2', '3', '4'],
      (id) => `Port ${id}`,
      'port',
      ['rj25'],
      (id) => `PORT_${id}`,
    ),
    ...connectors(
      ['M1', 'M2'],
      (id) => `Motor ${id}`,
      'port',
      ['motor'],
      (id) => id,
    ),
  ],
  componentTypes: [
    singleConnectorType('MOTOR', 'ACTION', ['motor'], {
      legacyBlockTypes: ['robBrick_motor_geared', 'robBrick_motor_big'],
    }),
    singleConnectorType('LEDMATRIX', 'ACTION', ['rj25'], {
      legacyBlockTypes: ['robBrick_led_matrix'],
    }),
    singleConnectorType('ULTRASONIC', 'SENSORS', ['rj25'], {
      legacyBlockTypes: ['robBrick_ultrasonic'],
    }),
    singleConnectorType('INFRARED', 'SENSORS', ['rj25'], {
      legacyBlockTypes: ['robBrick_infrared'],
    }),
    singleConnectorType('LIGHT', 'SENSORS', ['rj25'], { legacyBlockTypes: ['robBrick_light'] }),
    builtinType('KEYS'),
  ],
};

export const MBOT_PLATFORMS: RobotPluginManifest[] = [
  {
    id: 'mbot',
    group: 'mbot',
    displayName: 'Makeblock mBot',
    announcement: 'none',
    targetLanguage: 'cpp',
    codegen: { runtime: 'mbot' },
    sourceExtension: 'cpp',
    binaryExtension: 'hex',
    compilerFamily: 'avr',
    configurationStyle: 'port-blocks',
    hasSimulation: true,
    supportsMultiSim: true,
    kinematics: 'differential',
    supportedExtensions: [],
    transports: [
      {
        kind: 'webserial-stk500',
        labelI18nKey: 'TRANSPORT_WEBSERIAL_STK500',
        baudRate: 115200,
        boardFqbn: 'arduino:avr:uno',
      },
      TRANSPORTS.tokenDaemon,
    ],
    chassis: { file: 'mobile_diff_drive.svg', ids: MOBILE_DIFF_DRIVE_SVG_IDS },
    customCategories: [],
    configBlocks: [
      'robBrick_mBot-Brick',
      'robBrick_ultrasonic',
      'robBrick_infrared',
      'robBrick_motor_big',
    ],
    hardware: MBOT_HARDWARE,
    programmingBlocks: ALL_STANDARD_BLOCKS,
    dataTypes: DATA_TYPES.withImage,
    presetConfigurations: [
      standardPreset(
        'mbot',
        {
          BUTTON: builtinComponent('BUTTON', 'mbot_key', 'KEYS'),
          M1: builtinComponent('M1', 'm1', 'MOTOR', { PORT: 'M1' }, { MOTOR_DRIVE: 'LEFT' }),
          M2: builtinComponent('M2', 'm2', 'MOTOR', { PORT: 'M2' }, { MOTOR_DRIVE: 'RIGHT' }),
          '3': presetComponent('3', 'u3', 'ULTRASONIC', { PORT: '3' }),
          '2': presetComponent('2', 'ir2', 'INFRARED', { PORT: '2' }),
        },
        { wheelDiameterCm: 6.5, trackWidthCm: 11.5 },
      ),
    ],
  },
];
