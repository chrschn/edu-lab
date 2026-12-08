import type {
  ConfigComponentInstance,
  RobotPluginManifest,
  TransportDescriptor,
} from '@edulab/protocol';
import { ALL_STANDARD_BLOCKS, atBeginnerTier, DATA_TYPES } from '../common_blocks.js';
import { MOBILE_DIFF_DRIVE_SVG_IDS } from '../svg_ids.js';
import { builtinComponent, standardPreset } from '../manifest_builders.js';

function buildEdisonManifest(
  id: 'edisonv2' | 'edisonv3',
  displayName: string,
): RobotPluginManifest {
  const v3 = id === 'edisonv3';
  const components: Record<string, ConfigComponentInstance> = {
    _D: builtinComponent('_D', v3 ? 'ed3_drv' : 'ed_drv', 'DIFFERENTIALDRIVE'),
    IR: builtinComponent('IR', v3 ? 'ed3_ir' : 'ed_ir', 'INFRARED'),
    L: builtinComponent('L', v3 ? 'ed3_led' : 'ed_led', 'LED'),
    B: builtinComponent('B', v3 ? 'ed3_buz' : 'ed_buz', 'BUZZER'),
    PLAY: builtinComponent('PLAY', 'ed_key_play', 'KEYS'),
    REC: builtinComponent('REC', 'ed_key_rec', 'KEYS'),
    LLIGHT: builtinComponent('LLIGHT', 'ed_light_l', 'LIGHT'),
    RLIGHT: builtinComponent('RLIGHT', 'ed_light_r', 'LIGHT'),
    LINETRACKER: builtinComponent('LINETRACKER', 'ed_line', 'LIGHT'),
    SOUND: builtinComponent('SOUND', 'ed_sound', 'SOUND'),
    LMOTOR: builtinComponent('LMOTOR', 'ed_motor_l', 'MOTOR'),
    RMOTOR: builtinComponent('RMOTOR', 'ed_motor_r', 'MOTOR'),
  };
  const manifest: RobotPluginManifest = {
    id,
    group: 'edison',
    displayName,
    announcement: 'none',
    targetLanguage: 'python',
    codegen: { runtime: 'edison', features: ['sound-files'] },
    sourceExtension: 'py',
    binaryExtension: 'wav',
    compilerFamily: 'none',
    configurationStyle: 'fixed',
    hasSimulation: true,
    supportsMultiSim: true,
    kinematics: 'differential',
    supportedExtensions: ['nn'],
    // The robot computes with whole numbers only.
    nnActivations: ['linear'],
    nnIntegersOnly: true,
    transports: [
      // The V3 can also be flashed over USB.
      ...(v3
        ? [
            {
              kind: 'webusb-daplink',
              labelI18nKey: 'TRANSPORT_WEBUSB_DAPLINK',
              usbFilters: [{ vendorId: 0x16d0 }],
            } satisfies TransportDescriptor,
          ]
        : []),
      {
        kind: 'webaudio-edison',
        labelI18nKey: 'TRANSPORT_WEBAUDIO_EDISON',
      },
    ],
    chassis: { file: 'mobile_diff_drive.svg', ids: MOBILE_DIFF_DRIVE_SVG_IDS },
    simBackgrounds: ['simple_edison', 'draw', 'rescue', 'math'],
    // As in the legacy lab: 60 px minus its 10 px margin, at 3 px per cm.
    simStartPosCm: 50 / 3,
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
    programmingBlocks: atBeginnerTier(ALL_STANDARD_BLOCKS, ['robActions_play_file']),
    dataTypes: DATA_TYPES.edison,
    presetConfigurations: [
      standardPreset(id, components, { wheelDiameterCm: 3.5, trackWidthCm: 8.0 }),
    ],
  };
  return manifest;
}

export const EDISON_PLATFORMS: RobotPluginManifest[] = [
  buildEdisonManifest('edisonv2', 'Microbric Edison V2'),
  buildEdisonManifest('edisonv3', 'Microbric Edison V3'),
];
