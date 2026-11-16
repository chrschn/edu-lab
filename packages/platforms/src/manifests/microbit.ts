import type {
  Capability,
  ComponentType,
  ComponentTypeDef,
  ConfigComponentInstance,
  Connector,
  HardwareCatalogue,
  RobotPluginManifest,
} from '@edulab/protocol';
import {
  ALL_STANDARD_BLOCKS,
  COLOUR_PALETTES,
  DATA_TYPES,
  withColourPalette,
} from '../common_blocks.js';
import {
  AB_BUTTONS,
  LOGO_TOUCH_TYPE,
  builtinType,
  connectors,
  onboardConnectors,
  onboardKeysType,
  singleConnectorType,
} from '../hardware.js';
import { MOBILE_DIFF_DRIVE_SVG_IDS, STATIONARY_BOARD_SVG_IDS } from '../svg_ids.js';

/** Edge connector pins as `[id, label]`, and the ones with analog capabilities. */
function pinConnectors(
  pins: ReadonlyArray<readonly [string, string]>,
  analog: readonly string[],
): Connector[] {
  return pins.map(([id, label]) => ({
    id,
    label,
    kind: 'pin',
    provides: analog.includes(id) ? ['digital', 'analog'] : ['digital'],
  }));
}

/** Components on edge connector pins; legacy DIGITALIN and ANALOGIN write, the others read. */
function pinComponentTypes(): ComponentTypeDef[] {
  const pinType = (type: ComponentType, group: 'ACTION' | 'SENSORS', requires: Capability) =>
    singleConnectorType(type, group, [requires], {
      legacyBlockTypes: [`robConf_${type.toLowerCase()}`],
      legacyKeys: ['PIN1'],
    });
  return [
    pinType('DIGITALIN', 'ACTION', 'digital'),
    pinType('ANALOGIN', 'ACTION', 'analog'),
    pinType('DIGITALOUT', 'SENSORS', 'digital'),
    pinType('ANALOGOUT', 'SENSORS', 'analog'),
  ];
}

const MICROBIT_PINS: Array<[string, string]> = [
  ...Array.from({ length: 17 }, (_, n) => n),
  19,
  20,
].map((n) => [String(n), `P${n}`]);

/** The buzzer of the V1, connected to pin 0. */
const PIN0_BUZZER_TYPE: ComponentTypeDef = {
  type: 'BUZZER',
  group: 'ACTION',
  legacyBlockTypes: ['robConf_buzzer'],
  maxCount: 1,
  slots: [{ key: 'PORT', requires: ['digital'], hidden: true, default: '0' }],
};

function microbitHardware(v2: boolean): HardwareCatalogue {
  return {
    connectors: [
      ...pinConnectors(MICROBIT_PINS, ['0', '1', '2', '3', '4', '10']),
      ...onboardConnectors(v2 ? [...AB_BUTTONS, ['LOGO', 'Logo', 'CONNECTOR_LOGO']] : AB_BUTTONS, [
        'key',
      ]),
    ],
    componentTypes: [
      ...pinComponentTypes(),
      onboardKeysType(['robConf_key']),
      // The V1 has no speaker; its buzzer is connected to pin 0.
      v2 ? builtinType('BUZZER', ['robConf_buzzer']) : PIN0_BUZZER_TYPE,
      ...(v2 ? [builtinType('SOUND', ['robConf_sound']), LOGO_TOUCH_TYPE] : []),
      builtinType('DISPLAY'),
      builtinType('LIGHT', ['robConf_light']),
      builtinType('TEMPERATURE', ['robConf_temperature']),
      builtinType('GYRO', ['robConf_gyro']),
      builtinType('COMPASS', ['robConf_compass']),
      builtinType('ACCELEROMETER', ['robConf_accelerometer']),
    ],
  };
}

/** The Joy-Car has sockets for its motors, sensors, servos and LEDs, and free micro:bit pins. */
const JOYCAR_HARDWARE: HardwareCatalogue = {
  connectors: [
    ...pinConnectors(
      [
        ...['P0', 'P1', 'P8', 'P2', 'P12', 'P13', 'P14', 'P15', 'P16'].map(
          (pin): [string, string] => [pin, pin],
        ),
        ['P19', 'SCL'],
        ['P20', 'SDA'],
      ],
      ['P0', 'P1', 'P2'],
    ),
    ...connectors(
      ['MOT_L', 'MOT_R'],
      (id) => `Motor ${id === 'MOT_L' ? 'left' : 'right'}`,
      'port',
      ['joycar-motor'],
    ),
    ...connectors(['SERVO1', 'SERVO2'], (id) => `Servo ${id.slice(-1)}`, 'port', ['servo']),
    ...onboardConnectors(
      [['US', 'Ultrasonic socket', 'CONNECTOR_JOYCAR_ULTRASONIC']],
      ['joycar-ultrasonic'],
    ),
    // Sensor positions; legacy XML names the line trackers left and right differently.
    ...(
      [
        ['L', 'Left line sensor', 'CONNECTOR_JOYCAR_IR_L', 'LINE_TRK_L'],
        ['R', 'Right line sensor', 'CONNECTOR_JOYCAR_IR_R', 'LINE_TRK_R'],
        ['LINE_TRK_M', 'Middle line sensor', 'CONNECTOR_JOYCAR_IR_M', undefined],
        ['OBSTCL_L', 'Left obstacle sensor', 'CONNECTOR_JOYCAR_OBSTACLE_L', undefined],
        ['OBSTCL_R', 'Right obstacle sensor', 'CONNECTOR_JOYCAR_OBSTACLE_R', undefined],
      ] as const
    ).map(
      ([id, label, labelI18nKey, legacyId]): Connector => ({
        id,
        label,
        labelI18nKey,
        kind: 'onboard',
        provides: ['joycar-infrared'],
        legacyIds: legacyId ? [legacyId] : undefined,
      }),
    ),
    ...onboardConnectors(
      [
        ['B0', 'Front left LED', 'CONNECTOR_JOYCAR_LED_FL'],
        ['B2', 'Front right LED', 'CONNECTOR_JOYCAR_LED_FR'],
        ['B4', 'Rear left LED', 'CONNECTOR_JOYCAR_LED_RL'],
        ['B6', 'Rear right LED', 'CONNECTOR_JOYCAR_LED_RR'],
      ],
      ['joycar-rgbled'],
    ),
    ...onboardConnectors(AB_BUTTONS, ['key']),
  ],
  componentTypes: [
    {
      type: 'DIFFERENTIALDRIVE',
      group: 'ACTION',
      builtin: true,
      legacyBlockTypes: ['robConf_differentialdrive'],
      maxCount: 1,
      slots: [
        { key: 'MOTOR_L', references: 'MOTOR', default: 'MOT_L' },
        { key: 'MOTOR_R', references: 'MOTOR', default: 'MOT_R' },
      ],
    },
    singleConnectorType('MOTOR', 'ACTION', ['joycar-motor'], {
      legacyBlockTypes: ['robConf_motor'],
    }),
    singleConnectorType('SERVO', 'ACTION', ['servo'], { legacyBlockTypes: ['robConf_servo'] }),
    singleConnectorType('RGBLED', 'ACTION', ['joycar-rgbled'], {
      legacyBlockTypes: ['robConf_rgbled'],
    }),
    {
      type: 'ULTRASONIC',
      builtin: true,
      legacyBlockTypes: ['robConf_ultrasonic'],
      slots: [{ key: 'PORT', requires: ['joycar-ultrasonic'], hidden: true, default: 'US' }],
    },
    {
      ...singleConnectorType('INFRARED', 'SENSORS', ['joycar-infrared'], {
        legacyBlockTypes: ['robConf_infrared', 'robConf_line'],
        legacyKeys: ['BRICK_PORT'],
      }),
      builtin: true,
    },
    ...pinComponentTypes(),
    onboardKeysType(['robConf_key']),
    builtinType('BUZZER', ['robConf_buzzer']),
    builtinType('ENCODER', ['robConf_encoder']),
    builtinType('DISPLAY'),
    builtinType('LIGHT', ['robConf_light']),
    builtinType('TEMPERATURE', ['robConf_temperature']),
    builtinType('COMPASS', ['robConf_compass']),
    builtinType('ACCELEROMETER', ['robConf_accelerometer']),
    builtinType('SOUND', ['robConf_sound']),
    builtinType('LOGOTOUCH', ['robConf_logotouch']),
    builtinType('I2C_BUS', ['robConf_i2c_bus']),
  ],
};

function buildMicrobitManifest(
  id: 'microbit' | 'microbitv2',
  displayName: string,
): RobotPluginManifest {
  const components: Record<string, ConfigComponentInstance> = {
    A: {
      id: 'btn_a',
      name: 'A',
      componentType: 'KEYS',
      isBuiltin: true,
      connections: { PORT: 'A' },
      properties: {},
    },
    B: {
      id: 'btn_b',
      name: 'B',
      componentType: 'KEYS',
      isBuiltin: true,
      connections: { PORT: 'B' },
      properties: {},
    },
    _D: {
      id: 'disp',
      name: '_D',
      componentType: 'DISPLAY',
      isBuiltin: true,
      connections: {},
      properties: {},
    },
    _L: {
      id: 'light',
      name: '_L',
      componentType: 'LIGHT',
      isBuiltin: true,
      connections: {},
      properties: {},
    },
    _T: {
      id: 'temp',
      name: '_T',
      componentType: 'TEMPERATURE',
      isBuiltin: true,
      connections: {},
      properties: {},
    },
    _G: {
      id: 'gyro',
      name: '_G',
      componentType: 'GYRO',
      isBuiltin: true,
      connections: {},
      properties: {},
    },
    _C: {
      id: 'compass',
      name: '_C',
      componentType: 'COMPASS',
      isBuiltin: true,
      connections: {},
      properties: {},
    },
    _A: {
      id: 'accel',
      name: '_A',
      componentType: 'ACCELEROMETER',
      isBuiltin: true,
      connections: {},
      properties: {},
    },
  };

  const manifest: RobotPluginManifest = {
    id,
    group: id,
    displayName,
    announcement: 'none',
    targetLanguage: 'python',
    codegen: {
      runtime: 'micropython-mbed',
      boardModule: 'microbit',
      features: id === 'microbitv2' ? ['volume', 'sound-expressions'] : undefined,
    },
    sourceExtension: 'py',
    binaryExtension: 'hex',
    compilerFamily: 'mbed-hex-merge',
    configurationStyle: 'new-visual',
    hasSimulation: true,
    supportsMultiSim: false,
    kinematics: 'stationary',
    supportedExtensions: ['pxt'],
    transports: [
      {
        kind: 'webusb-daplink',
        labelI18nKey: 'TRANSPORT_WEBUSB_DAPLINK',
        usbFilters: [{ vendorId: 0x0d28, productId: 0x0204 }],
      },
      {
        kind: 'file-download',
        labelI18nKey: 'TRANSPORT_FILE_DOWNLOAD',
      },
    ],
    chassis: { file: 'stationary_board.svg', ids: STATIONARY_BOARD_SVG_IDS },
    robotView: {
      file: id === 'microbitv2' ? 'microbit_v2.svg' : 'microbit.svg',
      name: id === 'microbitv2' ? 'BBC micro:bit V2' : 'BBC micro:bit V1',
      matrix: {
        elementId: 'matrix',
        rows: 5,
        columns: 5,
        colors: [
          '#ffe263',
          '#ffe300',
          '#ffdb00',
          '#ffc900',
          '#ffb800',
          '#ff8f00',
          '#ff7100',
          '#ff4c02',
          '#ff0000',
        ],
      },
      keys: [
        { ports: ['A'], elementId: 'buttonA' },
        { ports: ['B'], elementId: 'buttonB' },
        { ports: ['A', 'B'], elementId: 'buttonAB' },
      ],
    },
    customCategories: [],
    configBlocks: [
      'robConf_key',
      'robConf_light',
      'robConf_temperature',
      'robConf_gyro',
      'robConf_compass',
      'robConf_accelerometer',
      'robConf_buzzer',
      'robConf_digitalin',
      'robConf_analogin',
    ],
    hardware: microbitHardware(id === 'microbitv2'),
    programmingBlocks: ALL_STANDARD_BLOCKS,
    dataTypes: DATA_TYPES.microbit,
    presetConfigurations: [
      {
        id: 'standard',
        name: 'Standard',
        nameI18nKey: 'PRESET_STANDARD',
        isDefault: true,
        configuration: {
          robot: id,
          presetId: 'standard',
          components,
        },
      },
    ],
  };

  if (id === 'microbitv2') {
    components._B = {
      id: 'buzzer',
      name: '_B',
      componentType: 'BUZZER',
      isBuiltin: true,
      connections: {},
      properties: {},
    };
    components._S = {
      id: 'sound',
      name: '_S',
      componentType: 'SOUND',
      isBuiltin: true,
      connections: {},
      properties: {},
    };
  }
  return manifest;
}

export const MICROBIT_PLATFORMS: RobotPluginManifest[] = [
  buildMicrobitManifest('microbit', 'BBC micro:bit V1'),
  buildMicrobitManifest('microbitv2', 'BBC micro:bit V2'),
  {
    id: 'joycar',
    group: 'joycar',
    displayName: 'Joy-Car (micro:bit V2)',
    announcement: 'none',
    targetLanguage: 'python',
    codegen: {
      runtime: 'micropython-mbed',
      boardModule: 'microbit',
      features: ['volume'],
      musicPin: 'pin16',
    },
    sourceExtension: 'py',
    binaryExtension: 'hex',
    compilerFamily: 'mbed-hex-merge',
    configurationStyle: 'new-visual',
    hasSimulation: true,
    supportsMultiSim: true,
    kinematics: 'differential',
    supportedExtensions: ['pxt'],
    transports: [
      {
        kind: 'webusb-daplink',
        labelI18nKey: 'TRANSPORT_WEBUSB_DAPLINK',
        usbFilters: [{ vendorId: 0x0d28, productId: 0x0204 }],
      },
      {
        kind: 'file-download',
        labelI18nKey: 'TRANSPORT_FILE_DOWNLOAD',
      },
    ],
    chassis: { file: 'mobile_diff_drive.svg', ids: MOBILE_DIFF_DRIVE_SVG_IDS },
    customCategories: [],
    configBlocks: [
      'robConf_differentialdrive',
      'robConf_ultrasonic',
      'robConf_infrared',
      'robConf_rgbled',
      'robConf_buzzer',
      'robConf_servo',
    ],
    hardware: JOYCAR_HARDWARE,
    programmingBlocks: withColourPalette(ALL_STANDARD_BLOCKS, COLOUR_PALETTES.bright),
    dataTypes: DATA_TYPES.withImage,
    presetConfigurations: [
      {
        id: 'standard',
        name: 'Standard',
        nameI18nKey: 'PRESET_JOYCAR',
        isDefault: true,
        configuration: {
          robot: 'joycar',
          presetId: 'standard',
          wheelDiameterCm: 6.5,
          trackWidthCm: 15.0,
          components: {
            A: {
              id: 'jc_key_a',
              name: 'A',
              componentType: 'KEYS',
              isBuiltin: true,
              connections: { PORT: 'A' },
              properties: {},
            },
            B: {
              id: 'jc_key_b',
              name: 'B',
              componentType: 'KEYS',
              isBuiltin: true,
              connections: { PORT: 'B' },
              properties: {},
            },
            ML: {
              id: 'jc_motor_l',
              name: 'ML',
              componentType: 'MOTOR',
              isBuiltin: true,
              connections: { PORT: 'MOT_L' },
              properties: {},
            },
            MR: {
              id: 'jc_motor_r',
              name: 'MR',
              componentType: 'MOTOR',
              isBuiltin: true,
              connections: { PORT: 'MOT_R' },
              properties: {},
            },
            _D: {
              id: 'jc_drive',
              name: '_D',
              componentType: 'DIFFERENTIALDRIVE',
              isBuiltin: true,
              connections: { MOTOR_L: 'MOT_L', MOTOR_R: 'MOT_R' },
              properties: {},
            },
            U: {
              id: 'jc_ultra',
              name: 'U',
              componentType: 'ULTRASONIC',
              isBuiltin: true,
              connections: { PORT: 'US' },
              properties: {},
            },
            IR_L: {
              id: 'jc_irl',
              name: 'IR_L',
              componentType: 'INFRARED',
              isBuiltin: true,
              connections: { PORT: 'L' },
              properties: {},
            },
            IR_R: {
              id: 'jc_irr',
              name: 'IR_R',
              componentType: 'INFRARED',
              isBuiltin: true,
              connections: { PORT: 'R' },
              properties: {},
            },
            _B: {
              id: 'jc_buzzer',
              name: '_B',
              componentType: 'BUZZER',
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
