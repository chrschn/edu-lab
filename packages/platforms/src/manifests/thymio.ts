import type { RobotPluginManifest } from '@edulab/protocol';
import {
  ALL_STANDARD_BLOCKS,
  atBeginnerTier,
  COLOUR_PALETTES,
  DATA_TYPES,
  withColourPalette,
  withTimedMotors,
} from '../common_blocks.js';
import { MOBILE_DIFF_DRIVE_SVG_IDS } from '../svg_ids.js';
import { builtinComponent, standardPreset } from '../manifest_builders.js';

export const THYMIO_PLATFORMS: RobotPluginManifest[] = [
  {
    id: 'thymio',
    group: 'thymio',
    displayName: 'Mobsya Thymio II',
    announcement: 'none',
    targetLanguage: 'aseba',
    codegen: { runtime: 'aseba', features: ['sound-files', 'timed-motors'] },
    sourceExtension: 'aesl',
    binaryExtension: 'aesl',
    compilerFamily: 'none',
    configurationStyle: 'fixed',
    hasSimulation: true,
    supportsMultiSim: true,
    kinematics: 'differential',
    supportedExtensions: [],
    transports: [
      {
        kind: 'websocket-thymio',
        labelI18nKey: 'TRANSPORT_WEBSOCKET_THYMIO',
      },
    ],
    chassis: { file: 'mobile_diff_drive.svg', ids: MOBILE_DIFF_DRIVE_SVG_IDS },
    simBackgrounds: ['simple_small', 'draw', 'rescue', 'math'],
    robotView: {
      file: 'thymio.svg',
      name: 'Mobsya Thymio II',
      leds: [
        { port: 'R', elementId: 'ledTopLeft' },
        { port: 'R', elementId: 'ledTopRight' },
      ],
      keys: [
        { ports: ['BUTTON_FORWARD'], elementId: 'forward' },
        { ports: ['BUTTON_BACKWARD'], elementId: 'backward' },
        { ports: ['BUTTON_LEFT'], elementId: 'left' },
        { ports: ['BUTTON_RIGHT'], elementId: 'right' },
        { ports: ['BUTTON_CENTER'], elementId: 'center' },
      ],
    },
    customCategories: [],
    programmingBlocks: withTimedMotors(
      withColourPalette(
        atBeginnerTier(ALL_STANDARD_BLOCKS, ['robActions_play_file']),
        COLOUR_PALETTES.bright,
      ),
    ),
    dataTypes: DATA_TYPES.thymio,
    presetConfigurations: [
      standardPreset(
        'thymio',
        {
          BUTTON_FORWARD: builtinComponent('BUTTON_FORWARD', 'thy_key_forward', 'KEYS', {
            PORT: 'FORWARD',
          }),
          BUTTON_BACKWARD: builtinComponent('BUTTON_BACKWARD', 'thy_key_backward', 'KEYS', {
            PORT: 'BACKWARD',
          }),
          BUTTON_LEFT: builtinComponent('BUTTON_LEFT', 'thy_key_left', 'KEYS', { PORT: 'LEFT' }),
          BUTTON_RIGHT: builtinComponent('BUTTON_RIGHT', 'thy_key_right', 'KEYS', {
            PORT: 'RIGHT',
          }),
          BUTTON_CENTER: builtinComponent('BUTTON_CENTER', 'thy_key_center', 'KEYS', {
            PORT: 'CENTER',
          }),
          _D: builtinComponent('_D', 'thy_drv', 'DIFFERENTIALDRIVE'),
          IR: builtinComponent('IR', 'thy_ir', 'INFRARED'),
          R: builtinComponent('R', 'thy_rgb', 'RGBLED'),
          B: builtinComponent('B', 'thy_buz', 'BUZZER'),
          LEFT: builtinComponent('LEFT', 'thy_motor_l', 'MOTOR'),
          RIGHT: builtinComponent('RIGHT', 'thy_motor_r', 'MOTOR'),
        },
        { wheelDiameterCm: 4.4, trackWidthCm: 9.5 },
      ),
    ],
  },
];
