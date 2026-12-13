import type { HardwareCatalogue, RobotPluginManifest } from '@edulab/protocol';
import { OPTIBOOT_ATMEGA328P } from '../avr_targets.js';
import { ALL_STANDARD_BLOCKS, DATA_TYPES, withTimedMotors } from '../common_blocks.js';
import { MBOT_SVG_IDS } from '../svg_ids.js';
import { builtinType, connectors, onboardConnectors, singleConnectorType } from '../hardware.js';
import {
  TRANSPORTS,
  builtinComponent,
  presetComponent,
  standardPreset,
} from '../manifest_builders.js';

/**
 * Ports 1 to 4 take every mBot module, motor ports M1 and M2 only motors. The mCore board has a
 * button, a buzzer, two RGB LEDs, an infrared transmitter and receiver, and a light sensor, which
 * programs read on port 6.
 */
const MBOT_HARDWARE: HardwareCatalogue = {
  connectors: [
    ...connectors(
      ['1', '2', '3', '4'],
      (id) => `Port ${id}`,
      'port',
      ['rj25'],
      (id) => `PORT_${id}`,
    ),
    ...connectors(
      ['M1', 'M2'],
      (id) => `Motor ${id}`,
      'port',
      ['motor'],
      (id) => id,
    ),
    ...onboardConnectors([['6', 'Built-in light sensor', 'CONNECTOR_LIGHT_INTERNAL']], ['analog']),
  ],
  componentTypes: [
    singleConnectorType('MOTOR', 'ACTION', ['motor'], {
      legacyBlockTypes: ['robBrick_motor_geared', 'robBrick_motor_big'],
    }),
    singleConnectorType('LEDMATRIX', 'ACTION', ['rj25'], {
      legacyBlockTypes: ['robBrick_led_matrix'],
    }),
    singleConnectorType('ULTRASONIC', 'SENSORS', ['rj25'], {
      legacyBlockTypes: ['robBrick_ultrasonic'],
    }),
    singleConnectorType('INFRARED', 'SENSORS', ['rj25'], {
      legacyBlockTypes: ['robBrick_infrared'],
    }),
    singleConnectorType('LIGHT', 'SENSORS', ['rj25', 'analog'], {
      legacyBlockTypes: ['robBrick_light'],
    }),
    builtinType('KEYS'),
    builtinType('BUZZER'),
    builtinType('RGBLED'),
    builtinType('IR_TRANSCEIVER'),
  ],
};

export const MBOT_PLATFORMS: RobotPluginManifest[] = [
  {
    id: 'mbot',
    group: 'mbot',
    displayName: 'mBot',
    announcement: 'none',
    targetLanguage: 'cpp',
    codegen: {
      runtime: 'mbot',
      features: [
        'line-sides',
        'matrix-images',
        'matrix-ports',
        'display-brightness',
        'timed-motors',
      ],
    },
    sourceExtension: 'cpp',
    binaryExtension: 'hex',
    compilerFamily: 'avr',
    configurationStyle: 'port-blocks',
    hasSimulation: true,
    supportsMultiSim: true,
    kinematics: 'differential',
    hardwareNotes: [
      'The mCore board has a button, a buzzer, a left and a right RGB LED, an infrared transmitter and receiver, and a light sensor.',
      'The line follower has a left and a right sensor, each of which sees a line or not.',
      'The optional LED matrix has 16 × 8 LEDs, each on or off.',
    ],
    supportedExtensions: ['nn'],
    transports: [
      {
        kind: 'webserial-stk500',
        labelI18nKey: 'TRANSPORT_WEBSERIAL_STK500',
        boardFqbn: 'arduino:avr:uno',
        // The mCore's USB serial chip, a CH340.
        usbFilters: [{ vendorId: 0x1a86 }],
        stk500: [OPTIBOOT_ATMEGA328P],
      },
      TRANSPORTS.tokenDaemon,
    ],
    chassis: { file: 'mbot.svg', ids: MBOT_SVG_IDS },
    robotView: {
      file: 'mbot.svg',
      name: 'mBot',
      // The optional LED matrix module, whose LEDs are on or off; the whole matrix dims.
      matrix: {
        elementId: 'matrix',
        rows: 8,
        columns: 16,
        dimmable: false,
        colors: [
          '#2b4a57',
          '#36596a',
          '#41697c',
          '#4d798e',
          '#5a89a1',
          '#679ab4',
          '#76abc7',
          '#86bcda',
          '#a1dffa',
        ],
      },
      keys: [{ ports: ['BUTTON'], elementId: 'button' }],
      leds: [
        { port: 'RGB_L', elementId: 'rgbLedLeft' },
        { port: 'RGB_R', elementId: 'rgbLedRight' },
      ],
    },
    customCategories: [],
    hardware: MBOT_HARDWARE,
    programmingBlocks: withTimedMotors(ALL_STANDARD_BLOCKS),
    dataTypes: DATA_TYPES.withImage,
    presetConfigurations: [
      standardPreset(
        'mbot',
        {
          BUTTON: builtinComponent('BUTTON', 'mbot_key', 'KEYS'),
          _B: builtinComponent('_B', 'mbot_buz', 'BUZZER'),
          RGB_L: builtinComponent('RGB_L', 'mbot_rgb_l', 'RGBLED'),
          RGB_R: builtinComponent('RGB_R', 'mbot_rgb_r', 'RGBLED'),
          _IR: builtinComponent('_IR', 'mbot_ir', 'IR_TRANSCEIVER'),
          INTERNAL: builtinComponent('INTERNAL', 'mbot_light', 'LIGHT', { PORT: '6' }),
          M1: builtinComponent('M1', 'm1', 'MOTOR', { PORT: 'M1' }, { MOTOR_DRIVE: 'LEFT' }),
          M2: builtinComponent('M2', 'm2', 'MOTOR', { PORT: 'M2' }, { MOTOR_DRIVE: 'RIGHT' }),
          '1': presetComponent('1', 'matrix1', 'LEDMATRIX', { PORT: '1' }),
          '2': presetComponent('2', 'ir2', 'INFRARED', { PORT: '2' }),
          '3': presetComponent('3', 'u3', 'ULTRASONIC', { PORT: '3' }),
        },
        // The track width as measured on the robot.
        { wheelDiameterCm: 6.4, trackWidthCm: 11.2 },
      ),
    ],
  },
];
