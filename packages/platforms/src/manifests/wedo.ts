import type { RobotPluginManifest } from '@edulab/protocol';
import {
  ALL_STANDARD_BLOCKS,
  COLOUR_PALETTES,
  DATA_TYPES,
  withColourPalette,
} from '../common_blocks.js';

export const WEDO_PLATFORMS: RobotPluginManifest[] = [
  {
    id: 'wedo',
    group: 'wedo',
    displayName: 'LEGO Education WeDo 2.0',
    announcement: 'none',
    targetLanguage: 'json',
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
    programmingBlocks: withColourPalette(ALL_STANDARD_BLOCKS, COLOUR_PALETTES.wedo),
    dataTypes: DATA_TYPES.wedo,
    presetConfigurations: [
      {
        id: 'standard',
        name: 'Standard',
        nameI18nKey: 'PRESET_STANDARD',
        isDefault: true,
        configuration: {
          robot: 'wedo',
          presetId: 'standard',
          components: {
            W: {
              id: 'wedo_hub',
              name: 'W',
              componentType: 'WEDO',
              isBuiltin: true,
              connections: {},
              properties: {},
            },
            M: {
              id: 'wedo_mot',
              name: 'M',
              componentType: 'MOTOR',
              isBuiltin: false,
              connections: { PORT: '1' },
              properties: {},
            },
            I: {
              id: 'wedo_ir',
              name: 'I',
              componentType: 'INFRARED',
              isBuiltin: false,
              connections: { PORT: '2' },
              properties: {},
            },
            R: {
              id: 'wedo_rgb',
              name: 'R',
              componentType: 'RGBLED',
              isBuiltin: true,
              connections: {},
              properties: {},
            },
            B: {
              id: 'wedo_buz',
              name: 'B',
              componentType: 'BUZZER',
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
