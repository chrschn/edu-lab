import type { HardwareCatalogue, RobotPluginManifest } from '@edulab/protocol';
import {
  ALL_STANDARD_BLOCKS,
  COLOUR_PALETTES,
  DATA_TYPES,
  withColourPalette,
} from '../common_blocks.js';
import { builtinType, connectors, singleConnectorType } from '../hardware.js';
import { builtinComponent, presetComponent, standardPreset } from '../manifest_builders.js';

/** Connectors 1 and 2 of the hub take every external component. */
const WEDO_HARDWARE: HardwareCatalogue = {
  connectors: connectors(['1', '2'], (id) => `Connector ${id}`, 'port', ['wedo']),
  componentTypes: [
    singleConnectorType('MOTOR', 'ACTION', ['wedo'], {
      legacyBlockTypes: ['robConf_motor'],
      legacyKeys: ['CONNECTOR'],
    }),
    singleConnectorType('INFRARED', 'SENSORS', ['wedo'], {
      legacyBlockTypes: ['robConf_infrared'],
      legacyKeys: ['CONNECTOR'],
    }),
    singleConnectorType('GYRO', 'SENSORS', ['wedo'], {
      legacyBlockTypes: ['robConf_gyro'],
      legacyKeys: ['CONNECTOR'],
    }),
    builtinType('WEDO', ['robBrick_WeDo-Brick', 'robConf_wedo']),
    builtinType('KEYS', ['robConf_key']),
    builtinType('RGBLED', ['robConf_rgbled']),
    builtinType('BUZZER', ['robConf_buzzer']),
  ],
};

export const WEDO_PLATFORMS: RobotPluginManifest[] = [
  {
    id: 'wedo',
    group: 'wedo',
    displayName: 'LEGO Education WeDo 2.0',
    announcement: 'none',
    targetLanguage: 'json',
    codegen: { runtime: 'stack-machine' },
    sourceExtension: 'json',
    binaryExtension: 'json',
    compilerFamily: 'none',
    configurationStyle: 'new-visual',
    hasSimulation: false,
    supportsMultiSim: false,
    kinematics: 'stationary',
    supportedExtensions: [],
    transports: [
      {
        kind: 'webble-wedo',
        labelI18nKey: 'TRANSPORT_WEBBLE_WEDO',
        bleServiceUuids: [
          '00001523-1212-efde-1523-785feabcd123',
          '00004f0e-1212-efde-1523-785feabcd123',
        ],
      },
    ],
    customCategories: [],
    configBlocks: [
      'robConf_wedo',
      'robConf_motor',
      'robConf_infrared',
      'robConf_gyro',
      'robConf_key',
      'robConf_rgbled',
      'robConf_buzzer',
    ],
    hardware: WEDO_HARDWARE,
    programmingBlocks: withColourPalette(ALL_STANDARD_BLOCKS, COLOUR_PALETTES.wedo),
    dataTypes: DATA_TYPES.wedo,
    presetConfigurations: [
      standardPreset('wedo', {
        W: builtinComponent('W', 'wedo_hub', 'WEDO'),
        M: presetComponent('M', 'wedo_mot', 'MOTOR', { PORT: '1' }),
        I: presetComponent('I', 'wedo_ir', 'INFRARED', { PORT: '2' }),
        R: builtinComponent('R', 'wedo_rgb', 'RGBLED'),
        B: builtinComponent('B', 'wedo_buz', 'BUZZER'),
      }),
    ],
  },
];
