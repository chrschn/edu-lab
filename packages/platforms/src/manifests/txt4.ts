import type { RobotPluginManifest } from '@edulab/protocol';
import {
  ALL_STANDARD_BLOCKS,
  COLOUR_PALETTES,
  DATA_TYPES,
  withColourPalette,
} from '../common_blocks.js';
import { MOBILE_DIFF_DRIVE_SVG_IDS } from '../svg_ids.js';

export const TXT4_PLATFORMS: RobotPluginManifest[] = [
  {
    id: 'txt4',
    group: 'txt4',
    displayName: 'Fischertechnik TXT 4.0',
    announcement: 'none',
    targetLanguage: 'python',
    sourceExtension: 'py',
    binaryExtension: 'ft',
    compilerFamily: 'python-zip',
    configurationStyle: 'new-visual',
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
    chassis: { file: 'mobile_diff_drive.svg', ids: MOBILE_DIFF_DRIVE_SVG_IDS },
    customCategories: [],
    configBlocks: [
      'robConf_differentialdrive',
      'robConf_encodermotor_txt4',
      'robConf_ultrasonic',
      'robConf_infrared',
      'robConf_touch',
      'robConf_camera_txt4',
      'robConf_led',
    ],
    programmingBlocks: withColourPalette(ALL_STANDARD_BLOCKS, COLOUR_PALETTES.bright),
    dataTypes: DATA_TYPES.standard,
    presetConfigurations: [
      {
        id: 'standard',
        name: 'Standard',
        nameI18nKey: 'PRESET_STANDARD',
        isDefault: true,
        configuration: {
          robot: 'txt4',
          presetId: 'standard',
          wheelDiameterCm: 6.0,
          trackWidthCm: 15.0,
          components: {
            LEFT: {
              id: 'txt_key_left',
              name: 'LEFT',
              componentType: 'KEYS',
              isBuiltin: true,
              connections: {},
              properties: {},
            },
            RIGHT: {
              id: 'txt_key_right',
              name: 'RIGHT',
              componentType: 'KEYS',
              isBuiltin: true,
              connections: {},
              properties: {},
            },
            _D: {
              id: 'txt_drv',
              name: '_D',
              componentType: 'DIFFERENTIALDRIVE',
              isBuiltin: false,
              connections: { MOTOR_L: 'M1', MOTOR_R: 'M2' },
              properties: {},
            },
            M1: {
              id: 'txt_m1',
              name: 'M1',
              componentType: 'MOTOR',
              isBuiltin: false,
              connections: { PORT: 'M1' },
              properties: { MOTOR_DRIVE: 'LEFT' },
            },
            M2: {
              id: 'txt_m2',
              name: 'M2',
              componentType: 'MOTOR',
              isBuiltin: false,
              connections: { PORT: 'M2' },
              properties: { MOTOR_DRIVE: 'RIGHT' },
            },
            U: {
              id: 'txt_us',
              name: 'U',
              componentType: 'ULTRASONIC',
              isBuiltin: false,
              connections: { PORT: 'I3' },
              properties: {},
            },
          },
        },
      },
    ],
  },
];
