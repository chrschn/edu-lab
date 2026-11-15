import type { ConfigComponentInstance, RobotPluginManifest } from '@edulab/protocol';
import {
  ALL_STANDARD_BLOCKS,
  COLOUR_PALETTES,
  DATA_TYPES,
  withColourPalette,
} from '../common_blocks.js';
import { MOBILE_DIFF_DRIVE_SVG_IDS, STATIONARY_BOARD_SVG_IDS } from '../svg_ids.js';

function buildMicrobitManifest(
  id: 'microbit' | 'microbitv2',
  displayName: string,
): RobotPluginManifest {
  const components: Record<string, ConfigComponentInstance> = {
    A: {
      id: 'btn_a',
      name: 'A',
      componentType: 'KEYS',
      isBuiltin: true,
      connections: { PORT: 'A' },
      properties: {},
    },
    B: {
      id: 'btn_b',
      name: 'B',
      componentType: 'KEYS',
      isBuiltin: true,
      connections: { PORT: 'B' },
      properties: {},
    },
    _D: {
      id: 'disp',
      name: '_D',
      componentType: 'DISPLAY',
      isBuiltin: true,
      connections: {},
      properties: {},
    },
    _L: {
      id: 'light',
      name: '_L',
      componentType: 'LIGHT',
      isBuiltin: true,
      connections: {},
      properties: {},
    },
    _T: {
      id: 'temp',
      name: '_T',
      componentType: 'TEMPERATURE',
      isBuiltin: true,
      connections: {},
      properties: {},
    },
    _G: {
      id: 'gyro',
      name: '_G',
      componentType: 'GYRO',
      isBuiltin: true,
      connections: {},
      properties: {},
    },
    _C: {
      id: 'compass',
      name: '_C',
      componentType: 'COMPASS',
      isBuiltin: true,
      connections: {},
      properties: {},
    },
    _A: {
      id: 'accel',
      name: '_A',
      componentType: 'ACCELEROMETER',
      isBuiltin: true,
      connections: {},
      properties: {},
    },
  };

  const manifest: RobotPluginManifest = {
    id,
    group: id,
    displayName,
    announcement: 'none',
    targetLanguage: 'python',
    sourceExtension: 'py',
    binaryExtension: 'hex',
    compilerFamily: 'mbed-hex-merge',
    configurationStyle: 'new-visual',
    hasSimulation: true,
    supportsMultiSim: false,
    kinematics: 'stationary',
    supportedExtensions: ['pxt'],
    transports: [
      {
        kind: 'webusb-daplink',
        labelI18nKey: 'TRANSPORT_WEBUSB_DAPLINK',
        usbFilters: [{ vendorId: 0x0d28, productId: 0x0204 }],
      },
      {
        kind: 'file-download',
        labelI18nKey: 'TRANSPORT_FILE_DOWNLOAD',
      },
    ],
    chassis: { file: 'stationary_board.svg', ids: STATIONARY_BOARD_SVG_IDS },
    robotView: {
      file: id === 'microbitv2' ? 'microbit_v2.svg' : 'microbit.svg',
      name: id === 'microbitv2' ? 'BBC micro:bit V2' : 'BBC micro:bit V1',
      matrix: {
        elementId: 'matrix',
        rows: 5,
        columns: 5,
        colors: [
          '#ffe263',
          '#ffe300',
          '#ffdb00',
          '#ffc900',
          '#ffb800',
          '#ff8f00',
          '#ff7100',
          '#ff4c02',
          '#ff0000',
        ],
      },
      keys: [
        { ports: ['A'], elementId: 'buttonA' },
        { ports: ['B'], elementId: 'buttonB' },
        { ports: ['A', 'B'], elementId: 'buttonAB' },
      ],
    },
    customCategories: [],
    configBlocks: [
      'robConf_key',
      'robConf_light',
      'robConf_temperature',
      'robConf_gyro',
      'robConf_compass',
      'robConf_accelerometer',
      'robConf_buzzer',
      'robConf_digitalin',
      'robConf_analogin',
    ],
    programmingBlocks: ALL_STANDARD_BLOCKS,
    dataTypes: DATA_TYPES.microbit,
    presetConfigurations: [
      {
        id: 'standard',
        name: 'Standard',
        nameI18nKey: 'PRESET_STANDARD',
        isDefault: true,
        configuration: {
          robot: id,
          presetId: 'standard',
          components,
        },
      },
    ],
  };

  if (id === 'microbitv2') {
    components._B = {
      id: 'buzzer',
      name: '_B',
      componentType: 'BUZZER',
      isBuiltin: true,
      connections: {},
      properties: {},
    };
    components._S = {
      id: 'sound',
      name: '_S',
      componentType: 'SOUND',
      isBuiltin: true,
      connections: {},
      properties: {},
    };
  }
  return manifest;
}

export const MICROBIT_PLATFORMS: RobotPluginManifest[] = [
  buildMicrobitManifest('microbit', 'BBC micro:bit V1'),
  buildMicrobitManifest('microbitv2', 'BBC micro:bit V2'),
  {
    id: 'joycar',
    group: 'joycar',
    displayName: 'Joy-Car (micro:bit V2)',
    announcement: 'none',
    targetLanguage: 'python',
    sourceExtension: 'py',
    binaryExtension: 'hex',
    compilerFamily: 'mbed-hex-merge',
    configurationStyle: 'new-visual',
    hasSimulation: true,
    supportsMultiSim: true,
    kinematics: 'differential',
    supportedExtensions: ['pxt'],
    transports: [
      {
        kind: 'webusb-daplink',
        labelI18nKey: 'TRANSPORT_WEBUSB_DAPLINK',
        usbFilters: [{ vendorId: 0x0d28, productId: 0x0204 }],
      },
      {
        kind: 'file-download',
        labelI18nKey: 'TRANSPORT_FILE_DOWNLOAD',
      },
    ],
    chassis: { file: 'mobile_diff_drive.svg', ids: MOBILE_DIFF_DRIVE_SVG_IDS },
    customCategories: [],
    configBlocks: [
      'robConf_differentialdrive',
      'robConf_ultrasonic',
      'robConf_infrared',
      'robConf_rgbled',
      'robConf_buzzer',
      'robConf_servo',
    ],
    programmingBlocks: withColourPalette(ALL_STANDARD_BLOCKS, COLOUR_PALETTES.bright),
    dataTypes: DATA_TYPES.withImage,
    presetConfigurations: [
      {
        id: 'standard',
        name: 'Standard',
        nameI18nKey: 'PRESET_JOYCAR',
        isDefault: true,
        configuration: {
          robot: 'joycar',
          presetId: 'standard',
          wheelDiameterCm: 6.5,
          trackWidthCm: 15.0,
          components: {
            A: {
              id: 'jc_key_a',
              name: 'A',
              componentType: 'KEYS',
              isBuiltin: true,
              connections: { PORT: 'A' },
              properties: {},
            },
            B: {
              id: 'jc_key_b',
              name: 'B',
              componentType: 'KEYS',
              isBuiltin: true,
              connections: { PORT: 'B' },
              properties: {},
            },
            _D: {
              id: 'jc_drive',
              name: '_D',
              componentType: 'DIFFERENTIALDRIVE',
              isBuiltin: true,
              connections: { MOTOR_L: 'MOT_L', MOTOR_R: 'MOT_R' },
              properties: {},
            },
            U: {
              id: 'jc_ultra',
              name: 'U',
              componentType: 'ULTRASONIC',
              isBuiltin: true,
              connections: { PORT: 'US' },
              properties: {},
            },
            IR_L: {
              id: 'jc_irl',
              name: 'IR_L',
              componentType: 'INFRARED',
              isBuiltin: true,
              connections: { PORT: 'L' },
              properties: {},
            },
            IR_R: {
              id: 'jc_irr',
              name: 'IR_R',
              componentType: 'INFRARED',
              isBuiltin: true,
              connections: { PORT: 'R' },
              properties: {},
            },
            _B: {
              id: 'jc_buzzer',
              name: '_B',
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
