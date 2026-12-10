import type {
  ComponentPropertyDef,
  ConfigComponentInstance,
  HardwareCatalogue,
  RobotPluginManifest,
} from '@edulab/protocol';
import {
  ALL_STANDARD_BLOCKS,
  COLOUR_PALETTES,
  DATA_TYPES,
  withColourPalette,
} from '../common_blocks.js';
import { builtinType, connectors, singleConnectorType } from '../hardware.js';
import { EV3_PICTURE_PATHS } from '../ev3_pictures.js';
import { EV3_SVG_IDS } from '../svg_ids.js';
import {
  TRANSPORTS,
  builtinComponent,
  presetComponent,
  standardPreset,
} from '../manifest_builders.js';

/** The settings of the legacy EV3 motor blocks; `OTHER` is any other power consumer. */
const EV3_MOTOR_PROPERTIES: ComponentPropertyDef[] = [
  {
    key: 'MOTOR_TYPE',
    labelI18nKey: 'CONFIGURATION_MOTOR_TYPE',
    options: [
      { value: 'LARGE', labelI18nKey: 'CONFIGURATION_MOTOR_LARGE' },
      { value: 'MEDIUM', labelI18nKey: 'CONFIGURATION_MOTOR_MEDIUM' },
      { value: 'OTHER', labelI18nKey: 'MOTOR_OTHER' },
    ],
    default: 'LARGE',
  },
  {
    key: 'MOTOR_REGULATION',
    labelI18nKey: 'MOTOR_REGULATION',
    options: [
      { value: 'TRUE', labelI18nKey: 'YES' },
      { value: 'FALSE', labelI18nKey: 'NO' },
    ],
    default: 'TRUE',
  },
  {
    key: 'MOTOR_REVERSE',
    labelI18nKey: 'MOTOR_ROTATION_REVERSE',
    options: [
      { value: 'OFF', labelI18nKey: 'MOTOR_FOREWARD' },
      { value: 'ON', labelI18nKey: 'MOTOR_BACKWARD' },
    ],
    default: 'OFF',
  },
  {
    key: 'MOTOR_DRIVE',
    labelI18nKey: 'MOTOR_SIDE',
    options: [
      { value: 'NONE', labelI18nKey: 'MOTOR_NONE' },
      { value: 'LEFT', labelI18nKey: 'MOTOR_LEFT' },
      { value: 'RIGHT', labelI18nKey: 'MOTOR_RIGHT' },
    ],
    default: 'NONE',
  },
];

/** Sensor ports 1 to 4 take only sensors, motor ports A to D only motors. */
const EV3_HARDWARE: HardwareCatalogue = {
  connectors: [
    ...connectors(
      ['1', '2', '3', '4'],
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
    singleConnectorType('TOUCH', 'SENSORS', ['sensor'], { legacyBlockTypes: ['robBrick_touch'] }),
    singleConnectorType('COLOR', 'SENSORS', ['sensor'], { legacyBlockTypes: ['robBrick_colour'] }),
    singleConnectorType('ULTRASONIC', 'SENSORS', ['sensor'], {
      legacyBlockTypes: ['robBrick_ultrasonic'],
    }),
    singleConnectorType('INFRARED', 'SENSORS', ['sensor'], {
      legacyBlockTypes: ['robBrick_infrared'],
    }),
    singleConnectorType('GYRO', 'SENSORS', ['sensor'], { legacyBlockTypes: ['robBrick_gyro'] }),
    singleConnectorType('SOUND', 'SENSORS', ['sensor'], { legacyBlockTypes: ['robBrick_sound'] }),
    singleConnectorType('COMPASS', 'SENSORS', ['sensor'], {
      legacyBlockTypes: ['robBrick_compass'],
    }),
    singleConnectorType('HT_COLOR', 'SENSORS', ['sensor'], {
      legacyBlockTypes: ['robBrick_htcolour', 'robBrick_HiTechnic_colour'],
    }),
    singleConnectorType('IRSEEKER', 'SENSORS', ['sensor'], {
      legacyBlockTypes: ['robBrick_irseeker'],
    }),
    singleConnectorType('MOTOR', 'ACTION', ['motor'], {
      legacyBlockTypes: ['robBrick_motor_big', 'robBrick_motor_middle', 'robBrick_actor'],
      properties: EV3_MOTOR_PROPERTIES,
    }),
    builtinType('DISPLAY'),
    builtinType('SPEAKER'),
    builtinType('BRICKLIGHT'),
    builtinType('KEYS'),
  ],
};

const EV3_DEFAULT_COMPONENTS: Record<string, ConfigComponentInstance> = {
  '1': presetComponent('1', 's1', 'TOUCH', { PORT: '1' }),
  '2': presetComponent('2', 's2', 'GYRO', { PORT: '2' }),
  '3': presetComponent('3', 's3', 'COLOR', { PORT: '3' }),
  '4': presetComponent('4', 's4', 'ULTRASONIC', { PORT: '4' }),
  B: presetComponent(
    'B',
    'mb',
    'MOTOR',
    { PORT: 'B' },
    { MOTOR_TYPE: 'LARGE', MOTOR_REGULATION: 'TRUE', MOTOR_REVERSE: 'OFF', MOTOR_DRIVE: 'RIGHT' },
  ),
  C: presetComponent(
    'C',
    'mc',
    'MOTOR',
    { PORT: 'C' },
    { MOTOR_TYPE: 'LARGE', MOTOR_REGULATION: 'TRUE', MOTOR_REVERSE: 'OFF', MOTOR_DRIVE: 'LEFT' },
  ),
  _D: builtinComponent('_D', 'ev3_disp', 'DISPLAY'),
  _B: builtinComponent('_B', 'ev3_spk', 'SPEAKER'),
  _L: builtinComponent('_L', 'ev3_led', 'BRICKLIGHT'),
  ENTER: builtinComponent('ENTER', 'ev3_key_enter', 'KEYS'),
  UP: builtinComponent('UP', 'ev3_key_up', 'KEYS'),
  DOWN: builtinComponent('DOWN', 'ev3_key_down', 'KEYS'),
  LEFT: builtinComponent('LEFT', 'ev3_key_left', 'KEYS'),
  RIGHT: builtinComponent('RIGHT', 'ev3_key_right', 'KEYS'),
  ESCAPE: builtinComponent('ESCAPE', 'ev3_key_escape', 'KEYS'),
};

/**
 * The EV3 variants: leJOS (Java), ev3dev and Pybricks (Python), xNN (ev3dev with neural networks,
 * simulation only).
 */
type Ev3Variant = 'ev3lejosv1' | 'ev3dev' | 'ev3pybricks' | 'xNN';

/** How ev3dev differs from leJOS. */
const EV3DEV: Partial<RobotPluginManifest> = {
  targetLanguage: 'python',
  codegen: {
    runtime: 'ev3dev',
    features: [
      'volume',
      'volume-reading',
      'sound-files',
      'speech',
      'motor-stop-mode',
      'motor-power',
      'ev3-pictures',
      'bluetooth',
      'colour-rgb',
      'text-position',
      'infrared-beacon',
      'infrared-remote',
      'type-casts',
    ],
  },
  dataTypes: DATA_TYPES.ev3dev,
  sourceExtension: 'py',
  binaryExtension: 'py',
  compilerFamily: 'none',
};

/** How ev3dev, Pybricks and xNN differ from leJOS. */
const EV3_VARIANTS: Record<Ev3Variant, Partial<RobotPluginManifest>> = {
  ev3lejosv1: {},
  ev3dev: EV3DEV,
  // Programs are compiled to MicroPython bytecode and sent by USB cable or Bluetooth.
  ev3pybricks: {
    targetLanguage: 'python',
    codegen: {
      runtime: 'pybricks-ev3',
      features: [
        'volume',
        'volume-reading',
        'motor-stop-mode',
        'motor-power',
        'ev3-pictures',
        'sensor-resets',
        'colour-rgb',
        'text-position',
        'infrared-beacon',
        'infrared-remote',
        'type-casts',
      ],
    },
    sourceExtension: 'py',
    binaryExtension: 'mpy',
    compilerFamily: 'python-mpy',
    hardwareNotes: [
      'Needs the Pybricks firmware 4.1 or later on the EV3.',
      'To connect by Bluetooth, pair the EV3 with the computer first.',
      'The back button stops the program, also while it waits for the Escape key.',
    ],
    transports: [
      {
        kind: 'webserial-pybricks',
        labelI18nKey: 'TRANSPORT_WEBSERIAL_PYBRICKS',
        baudRate: 115200,
        usbFilters: [{ vendorId: 0x0694, productId: 0x0005 }],
        // The Pybricks service of the paired EV3's RFCOMM port.
        bluetoothServiceClassIds: ['c5f50101-8280-46da-89f4-6d8051e4aeef'],
        linuxAccessUrl: 'https://github.com/pybricks/pbrick-rules#readme',
        supportsInterrupt: true,
      },
    ],
  },
  // ev3dev's blocks, which include all of leJOS's, so that legacy xNN programs keep theirs.
  xNN: {
    ...EV3DEV,
    group: 'xNN',
    builtinExtensions: ['nn'],
    hardwareNotes: [
      'Runs only in the simulation. To run a program on a real EV3, press the play button: the lab offers to convert it to EV3 (ev3dev) or EV3 (Pybricks).',
    ],
    transports: [
      {
        kind: 'sim-only',
        labelI18nKey: 'TRANSPORT_SIM_ONLY',
        convertTo: ['ev3dev', 'ev3pybricks'],
      },
    ],
  },
};

function buildEv3Manifest(id: Ev3Variant, displayName: string): RobotPluginManifest {
  const manifest: RobotPluginManifest = {
    id,
    group: 'ev3',
    displayName,
    announcement: 'none',
    targetLanguage: 'java',
    codegen: {
      runtime: 'lejos',
      features: [
        'volume',
        'volume-reading',
        'sound-files',
        'speech',
        'motor-stop-mode',
        'motor-power',
        'colour-rgb',
        'text-position',
        'infrared-beacon',
        'type-casts',
      ],
    },
    sourceExtension: 'java',
    binaryExtension: 'jar',
    compilerFamily: 'ev3-lejos',
    configurationStyle: 'port-blocks',
    hasSimulation: true,
    supportsMultiSim: true,
    kinematics: 'differential',
    supportedExtensions: ['nn'],
    transports: [TRANSPORTS.tokenDaemon],
    batteryVoltages: { 'li-ion': { empty: 7.1, full: 7.8 } },
    chassis: { file: 'ev3.svg', ids: EV3_SVG_IDS },
    robotView: {
      file: 'ev3.svg',
      name: 'EV3',
      display: { elementId: 'display', lineHeight: 16, pictures: EV3_PICTURE_PATHS },
      leds: [{ port: '_L', elementId: 'led' }],
      keys: [
        { ports: ['ESCAPE'], elementId: 'escape' },
        { ports: ['UP'], elementId: 'up' },
        { ports: ['LEFT'], elementId: 'left' },
        { ports: ['ENTER'], elementId: 'enter' },
        { ports: ['RIGHT'], elementId: 'right' },
        { ports: ['DOWN'], elementId: 'down' },
      ],
    },
    customCategories: [],
    hardware: EV3_HARDWARE,
    programmingBlocks: withColourPalette(ALL_STANDARD_BLOCKS, COLOUR_PALETTES.ev3),
    dataTypes: DATA_TYPES.standard,
    presetConfigurations: [
      standardPreset(id, EV3_DEFAULT_COMPONENTS, { wheelDiameterCm: 5.6, trackWidthCm: 18.0 }),
    ],
  };

  return { ...manifest, ...EV3_VARIANTS[id] };
}

export const EV3_PLATFORMS: RobotPluginManifest[] = [
  buildEv3Manifest('ev3lejosv1', 'EV3 (leJOS)'),
  buildEv3Manifest('ev3dev', 'EV3 (ev3dev)'),
  buildEv3Manifest('ev3pybricks', 'EV3 (Pybricks)'),
  buildEv3Manifest('xNN', 'xNN (Neural Networks & EV3 Simulator)'),
];
