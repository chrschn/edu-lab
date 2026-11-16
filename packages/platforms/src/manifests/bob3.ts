import type { ConfigComponentInstance, RobotPluginManifest } from '@edulab/protocol';
import {
  ALL_STANDARD_BLOCKS,
  COLOUR_PALETTES,
  DATA_TYPES,
  withColourPalette,
} from '../common_blocks.js';
import { STATIONARY_BOARD_SVG_IDS } from '../svg_ids.js';
import { TRANSPORTS, builtinComponent, standardPreset } from '../manifest_builders.js';

/** BOB3 and ROB3RTA share the same board; ROB3RTA's touch sensors are ears instead of arms. */
/** What distinguishes the ROB3RTA from the BOB3: its simulation, and ears instead of arms. */
const BOB3_VARIANTS: Record<
  'bob3' | 'rob3rta',
  {
    manifest: Partial<Pick<RobotPluginManifest, 'hasSimulation' | 'chassis' | 'robotView'>>;
    components: Record<string, ConfigComponentInstance>;
  }
> = {
  bob3: {
    manifest: {},
    components: {
      ARM_1: builtinComponent('ARM_1', 'arm1', 'TOUCH'),
      ARM_2: builtinComponent('ARM_2', 'arm2', 'TOUCH'),
    },
  },
  rob3rta: {
    manifest: {
      hasSimulation: true,
      chassis: { file: 'stationary_board.svg', ids: STATIONARY_BOARD_SVG_IDS },
      robotView: {
        file: 'rob3rta.svg',
        name: 'ROB3RTA',
        leds: [
          { port: 'EYE_1', elementId: 'eye1' },
          { port: 'EYE_2', elementId: 'eye2' },
        ],
      },
    },
    components: {
      EAR_1: builtinComponent('EAR_1', 'ear1', 'TOUCH'),
      EAR_2: builtinComponent('EAR_2', 'ear2', 'TOUCH'),
    },
  },
};

function buildBob3Manifest(id: 'bob3' | 'rob3rta', displayName: string): RobotPluginManifest {
  const variant = BOB3_VARIANTS[id];
  const components: Record<string, ConfigComponentInstance> = {
    EYE_1: builtinComponent('EYE_1', 'eye1', 'RGBLED'),
    EYE_2: builtinComponent('EYE_2', 'eye2', 'RGBLED'),
    IR: builtinComponent('IR', 'ir', 'INFRARED'),
    _T: builtinComponent('_T', 'temp', 'TEMPERATURE'),
    ...variant.components,
  };
  return {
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
      TRANSPORTS.tokenDaemon,
    ],
    customCategories: [],
    configBlocks: [],
    programmingBlocks: withColourPalette(ALL_STANDARD_BLOCKS, COLOUR_PALETTES.bob3),
    dataTypes: DATA_TYPES.bob3,
    presetConfigurations: [standardPreset(id, components)],
    ...variant.manifest,
  };
}

export const BOB3_PLATFORMS: RobotPluginManifest[] = [
  buildBob3Manifest('bob3', 'BOB3'),
  buildBob3Manifest('rob3rta', 'ROB3RTA'),
];
