import type { HardwareCatalogue, RobotPluginManifest } from '@edulab/protocol';
import {
  ALL_STANDARD_BLOCKS,
  COLOUR_PALETTES,
  DATA_TYPES,
  withColourPalette,
  withTimedMotors,
} from '../common_blocks.js';
import { builtinType, connectors, singleConnectorType } from '../hardware.js';
import { TRANSPORTS, builtinComponent, standardPreset } from '../manifest_builders.js';

const BOTNROLL_SENSOR_PORTS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'];

/** Sensor inputs 1 to 10 take sensors, motor outputs A to D motors. */
const BOTNROLL_HARDWARE: HardwareCatalogue = {
  connectors: [
    ...connectors(
      BOTNROLL_SENSOR_PORTS,
      (id) => `Sensor ${id}`,
      'port',
      ['sensor'],
      (id) => `S${id}`,
    ),
    ...connectors(
      ['A', 'B', 'C', 'D'],
      (id) => `Motor ${id}`,
      'port',
      ['motor'],
      (id) => `M${id}`,
    ),
  ],
  componentTypes: [
    singleConnectorType('MOTOR', 'ACTION', ['motor'], {
      legacyBlockTypes: ['robBrick_motor_middle', 'robBrick_motor_ardu'],
    }),
    singleConnectorType('INFRARED', 'SENSORS', ['sensor'], {
      legacyBlockTypes: ['robBrick_infrared'],
    }),
    singleConnectorType('LIGHT', 'SENSORS', ['sensor'], { legacyBlockTypes: ['robBrick_light'] }),
    singleConnectorType('COMPASS', 'SENSORS', ['sensor'], {
      legacyBlockTypes: ['robBrick_compass'],
    }),
    singleConnectorType('ULTRASONIC', 'SENSORS', ['sensor'], {
      legacyBlockTypes: ['robBrick_ultrasonic'],
    }),
    singleConnectorType('COLOR', 'SENSORS', ['sensor'], { legacyBlockTypes: ['robBrick_colour'] }),
    builtinType('KEYS'),
    builtinType('DISPLAY'),
    builtinType('BUZZER'),
  ],
};

export const BOTNROLL_PLATFORMS: RobotPluginManifest[] = [
  {
    id: 'botnroll',
    group: 'botnroll',
    displayName: "Bot'n Roll ONE A",
    announcement: 'none',
    targetLanguage: 'cpp',
    codegen: { runtime: 'botnroll', features: ['timed-motors'] },
    sourceExtension: 'cpp',
    binaryExtension: 'hex',
    compilerFamily: 'avr',
    configurationStyle: 'port-blocks',
    hasSimulation: false,
    supportsMultiSim: false,
    kinematics: 'differential',
    supportedExtensions: ['nn'],
    transports: [
      {
        kind: 'webserial-stk500',
        labelI18nKey: 'TRANSPORT_WEBSERIAL_STK500',
        baudRate: 57600,
        boardFqbn: 'arduino:avr:uno',
      },
      TRANSPORTS.tokenDaemon,
    ],
    customCategories: [],
    hardware: BOTNROLL_HARDWARE,
    programmingBlocks: withTimedMotors(withColourPalette(ALL_STANDARD_BLOCKS, COLOUR_PALETTES.ev3)),
    dataTypes: DATA_TYPES.standard,
    presetConfigurations: [
      standardPreset(
        'botnroll',
        {
          LEFT: builtinComponent('LEFT', 'bnr_key_left', 'KEYS'),
          ENTER: builtinComponent('ENTER', 'bnr_key_enter', 'KEYS'),
          RIGHT: builtinComponent('RIGHT', 'bnr_key_right', 'KEYS'),
          A: builtinComponent('A', 'm_a', 'MOTOR', { PORT: 'A' }, { MOTOR_DRIVE: 'LEFT' }),
          B: builtinComponent('B', 'm_b', 'MOTOR', { PORT: 'B' }, { MOTOR_DRIVE: 'RIGHT' }),
          LCD: builtinComponent('LCD', 'lcd', 'DISPLAY'),
          _B: builtinComponent('_B', 'bnr_buz', 'BUZZER'),
        },
        { wheelDiameterCm: 6.5, trackWidthCm: 15.0 },
      ),
    ],
  },
];
