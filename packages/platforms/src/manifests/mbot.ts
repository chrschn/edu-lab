import type { HardwareCatalogue, RobotPluginManifest } from '@edulab/protocol';
import { ALL_STANDARD_BLOCKS, DATA_TYPES } from '../common_blocks.js';
import { MOBILE_DIFF_DRIVE_SVG_IDS } from '../svg_ids.js';
import { builtinType, connectors, singleConnectorType } from '../hardware.js';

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
      {
        kind: 'token-daemon',
        labelI18nKey: 'TRANSPORT_TOKEN_DAEMON',
      },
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
      {
        id: 'standard',
        name: 'Standard',
        nameI18nKey: 'PRESET_STANDARD',
        isDefault: true,
        configuration: {
          robot: 'mbot',
          presetId: 'standard',
          wheelDiameterCm: 6.5,
          trackWidthCm: 11.5,
          components: {
            BUTTON: {
              id: 'mbot_key',
              name: 'BUTTON',
              componentType: 'KEYS',
              isBuiltin: true,
              connections: {},
              properties: {},
            },
            M1: {
              id: 'm1',
              name: 'M1',
              componentType: 'MOTOR',
              isBuiltin: true,
              connections: { PORT: 'M1' },
              properties: { MOTOR_DRIVE: 'LEFT' },
            },
            M2: {
              id: 'm2',
              name: 'M2',
              componentType: 'MOTOR',
              isBuiltin: true,
              connections: { PORT: 'M2' },
              properties: { MOTOR_DRIVE: 'RIGHT' },
            },
            '3': {
              id: 'u3',
              name: '3',
              componentType: 'ULTRASONIC',
              isBuiltin: false,
              connections: { PORT: '3' },
              properties: {},
            },
            '2': {
              id: 'ir2',
              name: '2',
              componentType: 'INFRARED',
              isBuiltin: false,
              connections: { PORT: '2' },
              properties: {},
            },
          },
        },
      },
    ],
  },
];
