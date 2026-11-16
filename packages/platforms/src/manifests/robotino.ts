import type { HardwareCatalogue, RobotPluginManifest } from '@edulab/protocol';
import { ALL_STANDARD_BLOCKS, DATA_TYPES } from '../common_blocks.js';
import { builtinType, connectors, singleConnectorType } from '../hardware.js';
import { OMNIDRIVE_SVG_IDS } from '../svg_ids.js';

const EIGHT = ['1', '2', '3', '4', '5', '6', '7', '8'];

/** Digital inputs DI, digital outputs DQ and analog inputs AI; the motors drive the omniwheels. */
const ROBOTINO_HARDWARE: HardwareCatalogue = {
  connectors: [
    ...connectors(
      EIGHT.map((n) => `DI${n}`),
      (id) => `Digital input ${id}`,
      'pin',
      ['di'],
    ),
    ...connectors(
      EIGHT.map((n) => `DQ${n}`),
      (id) => `Digital output ${id}`,
      'pin',
      ['dq'],
    ),
    ...connectors(
      EIGHT.map((n) => `AI${n}`),
      (id) => `Analog input ${id}`,
      'pin',
      ['ai'],
    ),
    ...connectors(['M1', 'M2', 'M3'], (id) => `Motor ${id}`, 'port', ['encoder']),
  ],
  componentTypes: [
    // Legacy names: DIGITALIN writes a digital output, DIGITALOUT and ANALOGOUT read inputs.
    singleConnectorType('DIGITALIN', 'ACTION', ['dq'], {
      legacyBlockTypes: ['robConf_digitalin'],
      legacyKeys: ['INPUT'],
    }),
    singleConnectorType('DIGITALOUT', 'SENSORS', ['di'], {
      legacyBlockTypes: ['robConf_digitalout'],
      legacyKeys: ['OUTPUT'],
    }),
    singleConnectorType('ANALOGOUT', 'SENSORS', ['ai'], {
      legacyBlockTypes: ['robConf_analogout'],
      legacyKeys: ['OUTPUT'],
    }),
    {
      type: 'OPTICAL',
      group: 'SENSORS',
      legacyBlockTypes: ['robConf_optical'],
      slots: [
        { key: 'BK', requires: ['di'], default: 'DI1' },
        { key: 'WH', requires: ['di'], default: 'DI2' },
      ],
    },
    {
      ...singleConnectorType('ENCODER', 'SENSORS', ['encoder'], {
        legacyBlockTypes: ['robConf_encoder'],
        legacyKeys: ['PORT1'],
      }),
      builtin: true,
    },
    builtinType('OMNIDRIVE', ['robConf_omnidrive']),
    builtinType('ODOMETRY', ['robConf_odometry']),
    builtinType('INFRARED', ['robConf_infrared']),
    builtinType('TOUCH', ['robConf_touch']),
    builtinType('CAMERA', ['robConf_camera']),
  ],
};

export const ROBOTINO_PLATFORMS: RobotPluginManifest[] = [
  {
    id: 'robotino',
    group: 'robotino',
    displayName: 'Festo Didactic Robotino',
    announcement: 'none',
    targetLanguage: 'python',
    codegen: { runtime: 'robotino' },
    sourceExtension: 'py',
    binaryExtension: 'py',
    compilerFamily: 'none',
    configurationStyle: 'new-visual',
    hasSimulation: true,
    supportsMultiSim: true,
    kinematics: 'omnidrive',
    supportedExtensions: [],
    transports: [
      {
        kind: 'token-daemon',
        labelI18nKey: 'TRANSPORT_TOKEN_DAEMON',
      },
    ],
    chassis: { file: 'omnidrive.svg', ids: OMNIDRIVE_SVG_IDS },
    simBackgrounds: ['square', 'maze'],
    customCategories: [],
    configBlocks: [
      'robConf_omnidrive',
      'robConf_odometry',
      'robConf_infrared',
      'robConf_touch',
      'robConf_camera',
      'robConf_optical',
    ],
    hardware: ROBOTINO_HARDWARE,
    programmingBlocks: ALL_STANDARD_BLOCKS,
    dataTypes: DATA_TYPES.standard,
    presetConfigurations: [
      {
        id: 'standard',
        name: 'Standard',
        nameI18nKey: 'PRESET_STANDARD',
        isDefault: true,
        configuration: {
          robot: 'robotino',
          presetId: 'standard',
          components: {
            _O: {
              id: 'rob_omni',
              name: '_O',
              componentType: 'OMNIDRIVE',
              isBuiltin: true,
              connections: {},
              properties: {},
            },
            _OD: {
              id: 'rob_odom',
              name: '_OD',
              componentType: 'ODOMETRY',
              isBuiltin: true,
              connections: {},
              properties: {},
            },
            _T: {
              id: 'rob_bump',
              name: '_T',
              componentType: 'TOUCH',
              isBuiltin: true,
              connections: {},
              properties: {},
            },
            _IR: {
              id: 'rob_ir',
              name: '_IR',
              componentType: 'INFRARED',
              isBuiltin: true,
              connections: {},
              properties: {},
            },
          },
        },
      },
    ],
  },
];
