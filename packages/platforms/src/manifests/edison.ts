import type { ConfigComponentInstance, RobotPluginManifest } from '@edulab/protocol';
import { ALL_STANDARD_BLOCKS, DATA_TYPES } from '../common_blocks.js';
import { MOBILE_DIFF_DRIVE_SVG_IDS } from '../svg_ids.js';

function buildEdisonManifest(
  id: 'edisonv2' | 'edisonv3',
  displayName: string,
): RobotPluginManifest {
  const components: Record<string, ConfigComponentInstance> = {
    _D: {
      id: 'ed_drv',
      name: '_D',
      componentType: 'DIFFERENTIALDRIVE',
      isBuiltin: true,
      connections: {},
      properties: {},
    },
    IR: {
      id: 'ed_ir',
      name: 'IR',
      componentType: 'INFRARED',
      isBuiltin: true,
      connections: {},
      properties: {},
    },
    L: {
      id: 'ed_led',
      name: 'L',
      componentType: 'LED',
      isBuiltin: true,
      connections: {},
      properties: {},
    },
    B: {
      id: 'ed_buz',
      name: 'B',
      componentType: 'BUZZER',
      isBuiltin: true,
      connections: {},
      properties: {},
    },
    PLAY: {
      id: 'ed_key_play',
      name: 'PLAY',
      componentType: 'KEYS',
      isBuiltin: true,
      connections: {},
      properties: {},
    },
    REC: {
      id: 'ed_key_rec',
      name: 'REC',
      componentType: 'KEYS',
      isBuiltin: true,
      connections: {},
      properties: {},
    },
    LLIGHT: {
      id: 'ed_light_l',
      name: 'LLIGHT',
      componentType: 'LIGHT',
      isBuiltin: true,
      connections: {},
      properties: {},
    },
    RLIGHT: {
      id: 'ed_light_r',
      name: 'RLIGHT',
      componentType: 'LIGHT',
      isBuiltin: true,
      connections: {},
      properties: {},
    },
    LINETRACKER: {
      id: 'ed_line',
      name: 'LINETRACKER',
      componentType: 'LIGHT',
      isBuiltin: true,
      connections: {},
      properties: {},
    },
    SOUND: {
      id: 'ed_sound',
      name: 'SOUND',
      componentType: 'SOUND',
      isBuiltin: true,
      connections: {},
      properties: {},
    },
    LMOTOR: {
      id: 'ed_motor_l',
      name: 'LMOTOR',
      componentType: 'MOTOR',
      isBuiltin: true,
      connections: {},
      properties: {},
    },
    RMOTOR: {
      id: 'ed_motor_r',
      name: 'RMOTOR',
      componentType: 'MOTOR',
      isBuiltin: true,
      connections: {},
      properties: {},
    },
  };
  const manifest: RobotPluginManifest = {
    id,
    group: 'edison',
    displayName,
    announcement: 'none',
    targetLanguage: 'python',
    codegen: { runtime: 'edison' },
    sourceExtension: 'py',
    binaryExtension: 'wav',
    compilerFamily: 'none',
    configurationStyle: 'fixed',
    hasSimulation: true,
    supportsMultiSim: true,
    kinematics: 'differential',
    supportedExtensions: [],
    transports: [
      {
        kind: 'webaudio-edison',
        labelI18nKey: 'TRANSPORT_WEBAUDIO_EDISON',
      },
    ],
    chassis: { file: 'mobile_diff_drive.svg', ids: MOBILE_DIFF_DRIVE_SVG_IDS },
    simBackgrounds: ['simple_edison', 'draw', 'rescue', 'math'],
    robotView: {
      file: 'edison.svg',
      name: 'Microbric Edison',
      leds: [
        { port: 'L', elementId: 'ledLeft' },
        { port: 'L', elementId: 'ledRight' },
      ],
      keys: [
        { ports: ['PLAY'], elementId: 'play' },
        { ports: ['REC'], elementId: 'rec' },
      ],
    },
    customCategories: [],
    configBlocks: [],
    programmingBlocks: ALL_STANDARD_BLOCKS,
    dataTypes: DATA_TYPES.edison,
    presetConfigurations: [
      {
        id: 'standard',
        name: 'Standard',
        nameI18nKey: 'PRESET_STANDARD',
        isDefault: true,
        configuration: {
          robot: id,
          presetId: 'standard',
          wheelDiameterCm: 3.5,
          trackWidthCm: 8.0,
          components,
        },
      },
    ],
  };

  if (id === 'edisonv3') {
    manifest.transports.unshift({
      kind: 'webusb-daplink',
      labelI18nKey: 'TRANSPORT_WEBUSB_DAPLINK',
      usbFilters: [{ vendorId: 0x16d0 }],
    });
    components._D.id = 'ed3_drv';
    components.IR.id = 'ed3_ir';
    components.L.id = 'ed3_led';
    components.B.id = 'ed3_buz';
  }
  return manifest;
}

export const EDISON_PLATFORMS: RobotPluginManifest[] = [
  buildEdisonManifest('edisonv2', 'Microbric Edison V2'),
  buildEdisonManifest('edisonv3', 'Microbric Edison V3'),
];
