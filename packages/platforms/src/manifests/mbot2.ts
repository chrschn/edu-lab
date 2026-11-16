import type { HardwareCatalogue, RobotPluginManifest } from '@edulab/protocol';
import {
  ALL_STANDARD_BLOCKS,
  COLOUR_PALETTES,
  DATA_TYPES,
  withColourPalette,
} from '../common_blocks.js';
import {
  AB_BUTTONS,
  builtinType,
  connectors,
  onboardConnectors,
  onboardKeysType,
  singleConnectorType,
} from '../hardware.js';
import {
  TRANSPORTS,
  builtinComponent,
  presetComponent,
  standardPreset,
} from '../manifest_builders.js';

/** The encoder motors sit on EM1 and EM2; mBuild modules are chained on the mBuild port. */
const MBOT2_HARDWARE: HardwareCatalogue = {
  connectors: [
    ...connectors(['EM1', 'EM2'], (id) => `Motor ${id}`, 'port', ['encoder-motor']),
    ...onboardConnectors(
      [
        ...AB_BUTTONS,
        ['UP', 'Joystick up', 'CONNECTOR_JOYSTICK_UP'],
        ['DOWN', 'Joystick down', 'CONNECTOR_JOYSTICK_DOWN'],
        ['LEFT', 'Joystick left', 'CONNECTOR_JOYSTICK_LEFT'],
        ['RIGHT', 'Joystick right', 'CONNECTOR_JOYSTICK_RIGHT'],
        ['CENTER', 'Joystick pressed', 'CONNECTOR_JOYSTICK_CENTER'],
      ],
      ['key'],
    ),
  ],
  componentTypes: [
    {
      ...singleConnectorType('ENCODER', 'ACTION', ['encoder-motor'], {
        legacyBlockTypes: ['robConf_encoder'],
        legacyKeys: ['PORT1'],
      }),
      builtin: true,
    },
    {
      type: 'DIFFERENTIALDRIVE',
      group: 'ACTION',
      builtin: true,
      legacyBlockTypes: ['robConf_differentialdrive'],
      maxCount: 1,
      slots: [
        { key: 'MOTOR_L', references: 'ENCODER', default: 'EM1' },
        { key: 'MOTOR_R', references: 'ENCODER', default: 'EM2' },
      ],
    },
    {
      type: 'ULTRASONIC',
      group: 'SENSORS',
      legacyBlockTypes: ['robBrick_mbuild_ultrasonic2', 'robConf_ultrasonic2'],
      slots: [],
    },
    {
      type: 'QUADRGB',
      group: 'SENSORS',
      legacyBlockTypes: ['robBrick_mbuild_quadrgb', 'robConf_quadrgb'],
      slots: [],
    },
    builtinType('MBUILD', ['robConf_mbuild_port']),
    builtinType('DISPLAY', ['robConf_lcd']),
    builtinType('RGBLED', ['robConf_rgbled']),
    builtinType('BUZZER', ['robConf_buzzer']),
    builtinType('SOUND', ['robConf_sound']),
    builtinType('LIGHT', ['robConf_light']),
    builtinType('GYRO', ['robConf_gyro']),
    builtinType('ACCELEROMETER', ['robConf_accelerometer']),
    builtinType('JOYSTICK', ['robConf_joystick']),
    onboardKeysType(['robConf_key']),
  ],
};

export const MBOT2_PLATFORMS: RobotPluginManifest[] = [
  {
    id: 'mbot2',
    group: 'mbot2',
    displayName: 'Makeblock mBot2 / CyberPi',
    announcement: 'none',
    targetLanguage: 'python',
    codegen: { runtime: 'mbot2', features: ['volume'] },
    sourceExtension: 'py',
    binaryExtension: 'py',
    compilerFamily: 'none',
    configurationStyle: 'new-visual',
    hasSimulation: false,
    supportsMultiSim: false,
    kinematics: 'differential',
    supportedExtensions: ['nn'],
    transports: [
      {
        kind: 'webserial-repl',
        labelI18nKey: 'TRANSPORT_WEBSERIAL_REPL',
        baudRate: 115200,
        usbFilters: [{ vendorId: 0x1a86, productId: 0x7523 }],
      },
      TRANSPORTS.tokenDaemon,
    ],
    customCategories: [],
    configBlocks: [
      'robConf_differentialdrive',
      'robConf_encoder',
      'robConf_ultrasonic2',
      'robConf_quadrgb',
      'robConf_lcd',
      'robConf_rgbled',
      'robConf_buzzer',
      'robConf_sound',
      'robConf_light',
      'robConf_gyro',
    ],
    hardware: MBOT2_HARDWARE,
    programmingBlocks: withColourPalette(ALL_STANDARD_BLOCKS, COLOUR_PALETTES.bright),
    dataTypes: DATA_TYPES.standard,
    presetConfigurations: [
      standardPreset(
        'mbot2',
        {
          A: builtinComponent('A', 'mb2_key_a', 'KEYS', { PORT: 'A' }),
          B: builtinComponent('B', 'mb2_key_b', 'KEYS', { PORT: 'B' }),
          UP: builtinComponent('UP', 'mb2_joy_up', 'KEYS', { PORT: 'UP' }),
          DOWN: builtinComponent('DOWN', 'mb2_joy_down', 'KEYS', { PORT: 'DOWN' }),
          LEFT: builtinComponent('LEFT', 'mb2_joy_left', 'KEYS', { PORT: 'LEFT' }),
          RIGHT: builtinComponent('RIGHT', 'mb2_joy_right', 'KEYS', { PORT: 'RIGHT' }),
          CENTER: builtinComponent('CENTER', 'mb2_joy_center', 'KEYS', { PORT: 'CENTER' }),
          L: builtinComponent('L', 'mb2_enc_l', 'ENCODER', { PORT: 'EM1' }),
          R: builtinComponent('R', 'mb2_enc_r', 'ENCODER', { PORT: 'EM2' }),
          _D: builtinComponent('_D', 'mb2_drv', 'DIFFERENTIALDRIVE', {
            MOTOR_L: 'EM1',
            MOTOR_R: 'EM2',
          }),
          _LCD: builtinComponent('_LCD', 'mb2_lcd', 'DISPLAY'),
          U: presetComponent('U', 'mb2_us', 'ULTRASONIC'),
        },
        { wheelDiameterCm: 6.4, trackWidthCm: 12.7 },
      ),
    ],
  },
];
