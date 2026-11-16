import type { ConfigComponentInstance, RobotPluginManifest } from '@edulab/protocol';
import {
  ALL_STANDARD_BLOCKS,
  COLOUR_PALETTES,
  DATA_TYPES,
  withColourPalette,
} from '../common_blocks.js';
import { STATIONARY_BOARD_SVG_IDS } from '../svg_ids.js';

/** BOB3 and ROB3RTA share the same board; ROB3RTA's touch sensors are ears instead of arms. */
function buildBob3Manifest(id: 'bob3' | 'rob3rta', displayName: string): RobotPluginManifest {
  const components: Record<string, ConfigComponentInstance> = {
    EYE_1: {
      id: 'eye1',
      name: 'EYE_1',
      componentType: 'RGBLED',
      isBuiltin: true,
      connections: {},
      properties: {},
    },
    EYE_2: {
      id: 'eye2',
      name: 'EYE_2',
      componentType: 'RGBLED',
      isBuiltin: true,
      connections: {},
      properties: {},
    },
    IR: {
      id: 'ir',
      name: 'IR',
      componentType: 'INFRARED',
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
  };
  const manifest: RobotPluginManifest = {
    id,
    group: id,
    displayName,
    announcement: 'none',
    targetLanguage: 'cpp',
    codegen: { runtime: 'nibo' },
    sourceExtension: 'cpp',
    binaryExtension: 'hex',
    compilerFamily: 'avr',
    configurationStyle: 'fixed',
    hasSimulation: false,
    supportsMultiSim: false,
    kinematics: 'stationary',
    supportedExtensions: [],
    transports: [
      {
        kind: 'webserial-progbob',
        labelI18nKey: 'TRANSPORT_WEBSERIAL_PROGBOB',
        baudRate: 115200,
        usbFilters: [{ vendorId: 0x16d0, productId: 0x0963 }],
      },
      {
        kind: 'token-daemon',
        labelI18nKey: 'TRANSPORT_TOKEN_DAEMON',
      },
    ],
    customCategories: [],
    configBlocks: [],
    programmingBlocks: withColourPalette(ALL_STANDARD_BLOCKS, COLOUR_PALETTES.bob3),
    dataTypes: DATA_TYPES.bob3,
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

  if (id === 'rob3rta') {
    manifest.hasSimulation = true;
    manifest.chassis = { file: 'stationary_board.svg', ids: STATIONARY_BOARD_SVG_IDS };
    manifest.robotView = {
      file: 'rob3rta.svg',
      name: 'ROB3RTA',
      leds: [
        { port: 'EYE_1', elementId: 'eye1' },
        { port: 'EYE_2', elementId: 'eye2' },
      ],
    };
    components.EAR_1 = {
      id: 'ear1',
      name: 'EAR_1',
      componentType: 'TOUCH',
      isBuiltin: true,
      connections: {},
      properties: {},
    };
    components.EAR_2 = {
      id: 'ear2',
      name: 'EAR_2',
      componentType: 'TOUCH',
      isBuiltin: true,
      connections: {},
      properties: {},
    };
  } else {
    components.ARM_1 = {
      id: 'arm1',
      name: 'ARM_1',
      componentType: 'TOUCH',
      isBuiltin: true,
      connections: {},
      properties: {},
    };
    components.ARM_2 = {
      id: 'arm2',
      name: 'ARM_2',
      componentType: 'TOUCH',
      isBuiltin: true,
      connections: {},
      properties: {},
    };
  }
  return manifest;
}

export const BOB3_PLATFORMS: RobotPluginManifest[] = [
  buildBob3Manifest('bob3', 'BOB3'),
  buildBob3Manifest('rob3rta', 'ROB3RTA'),
];
