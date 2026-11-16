import type { HardwareCatalogue, RobotPluginManifest } from '@edulab/protocol';
import {
  ALL_STANDARD_BLOCKS,
  COLOUR_PALETTES,
  DATA_TYPES,
  withColourPalette,
} from '../common_blocks.js';
import { builtinType, connectors, singleConnectorType } from '../hardware.js';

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
  ],
};

export const BOTNROLL_PLATFORMS: RobotPluginManifest[] = [
  {
    id: 'botnroll',
    group: 'botnroll',
    displayName: "Bot'n Roll ONE A",
    announcement: 'none',
    targetLanguage: 'cpp',
    codegen: { runtime: 'botnroll' },
    sourceExtension: 'cpp',
    binaryExtension: 'hex',
    compilerFamily: 'avr',
    configurationStyle: 'port-blocks',
    hasSimulation: false,
    supportsMultiSim: false,
    kinematics: 'differential',
    supportedExtensions: [],
    transports: [
      {
        kind: 'webserial-stk500',
        labelI18nKey: 'TRANSPORT_WEBSERIAL_STK500',
        baudRate: 57600,
        boardFqbn: 'arduino:avr:uno',
      },
      {
        kind: 'token-daemon',
        labelI18nKey: 'TRANSPORT_TOKEN_DAEMON',
      },
    ],
    customCategories: [],
    configBlocks: ['robBrick_botnroll-Brick'],
    hardware: BOTNROLL_HARDWARE,
    programmingBlocks: withColourPalette(ALL_STANDARD_BLOCKS, COLOUR_PALETTES.ev3),
    dataTypes: DATA_TYPES.standard,
    presetConfigurations: [
      {
        id: 'standard',
        name: 'Standard',
        nameI18nKey: 'PRESET_STANDARD',
        isDefault: true,
        configuration: {
          robot: 'botnroll',
          presetId: 'standard',
          wheelDiameterCm: 6.5,
          trackWidthCm: 15.0,
          components: {
            LEFT: {
              id: 'bnr_key_left',
              name: 'LEFT',
              componentType: 'KEYS',
              isBuiltin: true,
              connections: {},
              properties: {},
            },
            ENTER: {
              id: 'bnr_key_enter',
              name: 'ENTER',
              componentType: 'KEYS',
              isBuiltin: true,
              connections: {},
              properties: {},
            },
            RIGHT: {
              id: 'bnr_key_right',
              name: 'RIGHT',
              componentType: 'KEYS',
              isBuiltin: true,
              connections: {},
              properties: {},
            },
            A: {
              id: 'm_a',
              name: 'A',
              componentType: 'MOTOR',
              isBuiltin: true,
              connections: { PORT: 'A' },
              properties: { MOTOR_DRIVE: 'LEFT' },
            },
            B: {
              id: 'm_b',
              name: 'B',
              componentType: 'MOTOR',
              isBuiltin: true,
              connections: { PORT: 'B' },
              properties: { MOTOR_DRIVE: 'RIGHT' },
            },
            LCD: {
              id: 'lcd',
              name: 'LCD',
              componentType: 'DISPLAY',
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
