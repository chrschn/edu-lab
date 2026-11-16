import type { ConnectionKey, HardwareCatalogue, RobotPluginManifest } from '@edulab/protocol';
import {
  ALL_STANDARD_BLOCKS,
  COLOUR_PALETTES,
  DATA_TYPES,
  withColourPalette,
} from '../common_blocks.js';
import { builtinType, connectors, singleConnectorType } from '../hardware.js';
import { MOBILE_DIFF_DRIVE_SVG_IDS } from '../svg_ids.js';

const TXT4_INPUTS = ['I1', 'I2', 'I3', 'I4', 'I5', 'I6', 'I7', 'I8'];
const TXT4_MOTORS = ['M1', 'M2', 'M3', 'M4'];
const OMNIDRIVE_KEYS: ConnectionKey[] = ['MOTOR_FL', 'MOTOR_FR', 'MOTOR_RL', 'MOTOR_RR'];

/** Inputs I1 to I8 take sensors, outputs O1 to O8 lamps, M1 to M4 motors, C1 to C4 encoders. */
const TXT4_HARDWARE: HardwareCatalogue = {
  connectors: [
    ...connectors(TXT4_INPUTS, (id) => `Input ${id}`, 'port', ['input']),
    ...connectors(
      ['O1', 'O2', 'O3', 'O4', 'O5', 'O6', 'O7', 'O8'],
      (id) => `Output ${id}`,
      'port',
      ['output'],
    ),
    ...connectors(TXT4_MOTORS, (id) => `Motor ${id}`, 'port', ['motor']),
    ...connectors(['S1', 'S2', 'S3'], (id) => `Servo ${id}`, 'port', ['servo']),
    ...connectors(['C1', 'C2', 'C3', 'C4'], (id) => `Counter ${id}`, 'port', ['counter']),
    ...connectors(['USB1', 'USB2'], (id) => id, 'port', ['usb']),
  ],
  componentTypes: [
    singleConnectorType('MOTOR', 'ACTION', ['motor'], {
      legacyBlockTypes: ['robConf_encodermotor_txt4', 'robConf_motor'],
    }),
    {
      type: 'DIFFERENTIALDRIVE',
      group: 'ACTION',
      legacyBlockTypes: ['robConf_differentialdrive'],
      maxCount: 1,
      slots: [
        { key: 'MOTOR_L', references: 'MOTOR', default: 'M1' },
        { key: 'MOTOR_R', references: 'MOTOR', default: 'M2' },
      ],
    },
    {
      type: 'OMNIDRIVE',
      group: 'ACTION',
      legacyBlockTypes: ['robConf_omnidrive'],
      maxCount: 1,
      slots: OMNIDRIVE_KEYS.map((key, i) => ({
        key,
        references: 'MOTOR',
        default: TXT4_MOTORS[i],
      })),
    },
    singleConnectorType('SERVO', 'ACTION', ['servo'], { legacyBlockTypes: ['robConf_servo'] }),
    singleConnectorType('LED', 'ACTION', ['output'], {
      default: 'O5',
      legacyBlockTypes: ['robConf_led'],
    }),
    singleConnectorType('ENCODER', 'SENSORS', ['counter'], {
      legacyBlockTypes: ['robConf_encoder'],
    }),
    singleConnectorType('ULTRASONIC', 'SENSORS', ['input'], {
      legacyBlockTypes: ['robConf_ultrasonic'],
    }),
    {
      type: 'INFRARED',
      group: 'SENSORS',
      legacyBlockTypes: ['robConf_infrared'],
      slots: [
        { key: 'PORTL', requires: ['input'], default: 'I1' },
        { key: 'PORTR', requires: ['input'], default: 'I2' },
      ],
    },
    // Buttons on inputs; KEYS are the buttons of the display.
    singleConnectorType('TOUCH', 'SENSORS', ['input'], {
      legacyBlockTypes: ['robConf_touch', 'robConf_key'],
    }),
    singleConnectorType('LIGHT', 'SENSORS', ['input'], {
      default: 'I1',
      legacyBlockTypes: ['robConf_light'],
    }),
    singleConnectorType('PHOTOTRANSISTOR', 'SENSORS', ['input'], {
      default: 'I1',
      legacyBlockTypes: ['robConf_phototransistor'],
    }),
    singleConnectorType('TEMPERATURE', 'SENSORS', ['input'], {
      default: 'I1',
      legacyBlockTypes: ['robConf_temperature'],
    }),
    singleConnectorType('CAMERA', 'SENSORS', ['usb'], {
      default: 'USB1',
      legacyBlockTypes: ['robConf_camera_txt4'],
    }),
    // Detectors evaluate the camera image; sensors on the I2C bus need no connector.
    {
      type: 'COLORDETECTOR',
      group: 'SENSORS',
      legacyBlockTypes: ['robConf_colordetector_txt4'],
      slots: [],
    },
    { type: 'LINEDETECTOR', group: 'SENSORS', legacyBlockTypes: ['robConf_line_txt4'], slots: [] },
    {
      type: 'BALLDETECTOR',
      group: 'SENSORS',
      legacyBlockTypes: ['robConf_balldetector_txt4'],
      slots: [],
    },
    {
      type: 'MOTIONDETECTOR',
      group: 'SENSORS',
      legacyBlockTypes: ['robConf_motiondetector_txt4'],
      slots: [],
    },
    {
      type: 'ENVIRONMENTAL',
      group: 'SENSORS',
      legacyBlockTypes: ['robConf_environmental'],
      slots: [],
    },
    { type: 'GESTURE', group: 'SENSORS', legacyBlockTypes: ['robConf_gesture'], slots: [] },
    { type: 'IMU', group: 'SENSORS', legacyBlockTypes: ['robConf_imu'], slots: [] },
    builtinType('DISPLAY', ['robConf_display']),
    builtinType('KEYS'),
  ],
};

export const TXT4_PLATFORMS: RobotPluginManifest[] = [
  {
    id: 'txt4',
    group: 'txt4',
    displayName: 'Fischertechnik TXT 4.0',
    announcement: 'none',
    targetLanguage: 'python',
    codegen: { runtime: 'txt4' },
    sourceExtension: 'py',
    binaryExtension: 'ft',
    compilerFamily: 'python-zip',
    configurationStyle: 'new-visual',
    hasSimulation: true,
    supportsMultiSim: true,
    kinematics: 'differential',
    supportedExtensions: ['nn'],
    transports: [
      {
        kind: 'token-daemon',
        labelI18nKey: 'TRANSPORT_TOKEN_DAEMON',
      },
    ],
    chassis: { file: 'mobile_diff_drive.svg', ids: MOBILE_DIFF_DRIVE_SVG_IDS },
    customCategories: [],
    configBlocks: [
      'robConf_differentialdrive',
      'robConf_encodermotor_txt4',
      'robConf_ultrasonic',
      'robConf_infrared',
      'robConf_touch',
      'robConf_camera_txt4',
      'robConf_led',
    ],
    hardware: TXT4_HARDWARE,
    programmingBlocks: withColourPalette(ALL_STANDARD_BLOCKS, COLOUR_PALETTES.bright),
    dataTypes: DATA_TYPES.standard,
    presetConfigurations: [
      {
        id: 'standard',
        name: 'Standard',
        nameI18nKey: 'PRESET_STANDARD',
        isDefault: true,
        configuration: {
          robot: 'txt4',
          presetId: 'standard',
          wheelDiameterCm: 6.0,
          trackWidthCm: 15.0,
          components: {
            LEFT: {
              id: 'txt_key_left',
              name: 'LEFT',
              componentType: 'KEYS',
              isBuiltin: true,
              connections: {},
              properties: {},
            },
            RIGHT: {
              id: 'txt_key_right',
              name: 'RIGHT',
              componentType: 'KEYS',
              isBuiltin: true,
              connections: {},
              properties: {},
            },
            _D: {
              id: 'txt_drv',
              name: '_D',
              componentType: 'DIFFERENTIALDRIVE',
              isBuiltin: false,
              connections: { MOTOR_L: 'M1', MOTOR_R: 'M2' },
              properties: {},
            },
            M1: {
              id: 'txt_m1',
              name: 'M1',
              componentType: 'MOTOR',
              isBuiltin: false,
              connections: { PORT: 'M1' },
              properties: { MOTOR_DRIVE: 'LEFT' },
            },
            M2: {
              id: 'txt_m2',
              name: 'M2',
              componentType: 'MOTOR',
              isBuiltin: false,
              connections: { PORT: 'M2' },
              properties: { MOTOR_DRIVE: 'RIGHT' },
            },
            U: {
              id: 'txt_us',
              name: 'U',
              componentType: 'ULTRASONIC',
              isBuiltin: false,
              connections: { PORT: 'I3' },
              properties: {},
            },
          },
        },
      },
    ],
  },
];
