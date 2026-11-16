import type {
  CodegenProfile,
  ConfigComponentInstance,
  Connector,
  HardwareCatalogue,
  PresetConfiguration,
  RobotId,
  RobotPluginManifest,
  RobotView,
  RobotViewKey,
  RobotViewMatrix,
} from '@edulab/protocol';
import { ALL_STANDARD_BLOCKS, DATA_TYPES } from '../common_blocks.js';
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

type CalliopeId = 'calliope2017NoBlue' | 'calliope2017' | 'calliope2016' | 'calliopev3';

/** Pins as `[id, label]`; the analog ones can also be read and written as analog values. */
const CALLIOPE_PINS: ReadonlyArray<readonly [string, string]> = [
  ['0', 'P0'],
  ['1', 'P1'],
  ['2', 'P2'],
  ['3', 'P3'],
  ['4', 'A0'],
  ['5', 'A1'],
  ...['04', '05', '06', '07', '08', '09', '10', '11', '12', '16', '17', '18', '19'].map(
    (n): [string, string] => [`C${n}`, `C${n}`],
  ),
];
const CALLIOPE_ANALOG_PINS = ['1', '2', '5', 'C04', 'C05', 'C06', 'C16', 'C17'];

/** MicroPython on the Calliope mini V3, whose pin objects are named differently from its pins. */
const CALLIOPE_V3_CODEGEN: CodegenProfile = {
  runtime: 'micropython-mbed',
  boardModule: 'calliopemini',
  features: ['volume', 'sound-expressions'],
  pinNames: {
    '0': 'pin0',
    '1': 'pin1',
    '2': 'pin2',
    '3': 'pin3',
    '4': 'pin_A0_SCL',
    '5': 'pin_A1_RX',
    C04: 'pin4',
    C05: 'pin5',
    C06: 'pin6',
    C07: 'pin7',
    C08: 'pin8',
    C09: 'pin9',
    C10: 'pin10',
    C11: 'pin11',
    C12: 'pin12',
    C16: 'pin_A1_RX',
    C17: 'pin_A1_TX',
    C18: 'pin18',
    C19: 'pin19',
  },
};

function calliopeHardware(id: CalliopeId): HardwareCatalogue {
  const pins = CALLIOPE_PINS.map(
    ([pin, label]): Connector => ({
      id: pin,
      label,
      kind: 'pin',
      provides: CALLIOPE_ANALOG_PINS.includes(pin) ? ['digital', 'analog'] : ['digital'],
    }),
  );
  // A1 is the Grove socket; legacy XML named it 1 for some sensors.
  const a1 = pins.find((pin) => pin.id === '5');
  if (a1) Object.assign(a1, { provides: [...a1.provides, 'grove'], legacyIds: ['1'] });
  const v3 = id === 'calliopev3';
  return {
    connectors: [
      ...pins,
      ...connectors(['A', 'B'], (port) => `Motor ${port}`, 'port', ['motor']),
      ...onboardConnectors(v3 ? [...AB_BUTTONS, ['LOGO', 'Logo', 'CONNECTOR_LOGO']] : AB_BUTTONS, [
        'key',
      ]),
      // Connectors of the Calli:bot, under the names programs use for them.
      ...onboardConnectors(
        [
          ['MOTOR_L', 'Calli:bot left motor', 'CONNECTOR_CALLIBOT_MOTOR_L'],
          ['MOTOR_R', 'Calli:bot right motor', 'CONNECTOR_CALLIBOT_MOTOR_R'],
        ],
        ['callibot-motor'],
      ),
      {
        id: 'U',
        label: 'Calli:bot ultrasonic sensor',
        labelI18nKey: 'CONNECTOR_CALLIBOT_ULTRASONIC',
        kind: 'onboard',
        provides: ['callibot-ultrasonic'],
        legacyIds: ['ULTRASONIC'],
      },
      ...(['L', 'R'] as const).map(
        (side): Connector => ({
          id: `IR_${side}`,
          label: `Calli:bot ${side === 'L' ? 'left' : 'right'} line sensor`,
          labelI18nKey: `CONNECTOR_CALLIBOT_IR_${side}`,
          kind: 'onboard',
          provides: ['callibot-infrared'],
          legacyIds: [`INFRARED_${side}`],
        }),
      ),
    ],
    componentTypes: [
      singleConnectorType('MOTOR', 'ACTION', ['motor', 'callibot-motor'], {
        legacyBlockTypes: ['robConf_motor', 'robConf_motorc'],
        legacyKeys: ['PIN1'],
      }),
      singleConnectorType('SERVO', 'ACTION', ['analog'], {
        legacyBlockTypes: ['robConf_servo'],
        legacyKeys: ['PIN1'],
      }),
      // Legacy names: DIGITALIN and ANALOGIN write a pin, DIGITALOUT and ANALOGOUT read one.
      singleConnectorType('DIGITALIN', 'ACTION', ['digital'], {
        legacyBlockTypes: ['robConf_digitalin'],
        legacyKeys: ['PIN1'],
      }),
      singleConnectorType('ANALOGIN', 'ACTION', ['analog'], {
        legacyBlockTypes: ['robConf_analogin'],
        legacyKeys: ['PIN1'],
      }),
      {
        type: 'CALLIBOT',
        group: 'ACTION',
        legacyBlockTypes: ['robConf_callibot2', 'robConf_callibot'],
        maxCount: 1,
        slots: [],
        parts: ['DIFFERENTIALDRIVE', 'MOTOR', 'RGBLED', 'LED', 'ULTRASONIC', 'INFRARED'],
      },
      singleConnectorType('ULTRASONIC', 'SENSORS', ['grove', 'callibot-ultrasonic'], {
        default: '5',
        legacyBlockTypes: ['robConf_ultrasonic', 'robConf_ultrasonicc'],
        legacyKeys: ['PIN1'],
      }),
      singleConnectorType('INFRARED', 'SENSORS', ['callibot-infrared'], {
        legacyBlockTypes: ['robConf_infrared'],
      }),
      singleConnectorType('DIGITALOUT', 'SENSORS', ['digital'], {
        legacyBlockTypes: ['robConf_digitalout'],
        legacyKeys: ['PIN1'],
      }),
      singleConnectorType('ANALOGOUT', 'SENSORS', ['analog'], {
        legacyBlockTypes: ['robConf_analogout'],
        legacyKeys: ['PIN1'],
      }),
      onboardKeysType(['robConf_key']),
      ...(v3 ? [LOGO_TOUCH_TYPE] : []),
      builtinType('DISPLAY'),
      builtinType('LIGHT', ['robConf_light']),
      builtinType('TEMPERATURE', ['robConf_temperature']),
      builtinType('BUZZER', ['robConf_buzzer']),
      builtinType('RGBLED', ['robConf_rgbledh', 'robConf_rgbled', 'robConf_rgbLedhp']),
      builtinType('GYRO', ['robConf_gyro']),
      builtinType('COMPASS', ['robConf_compass']),
      builtinType('ACCELEROMETER', ['robConf_accelerometer']),
      builtinType('SOUND', ['robConf_sound']),
    ],
  };
}

function createCalliopeBaseComponents(): Record<string, ConfigComponentInstance> {
  return {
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
    _B: {
      id: 'buzzer',
      name: '_B',
      componentType: 'BUZZER',
      isBuiltin: true,
      connections: {},
      properties: {},
    },
    _R: {
      id: 'rgb',
      name: '_R',
      componentType: 'RGBLED',
      isBuiltin: true,
      connections: {},
      properties: { LED_COUNT: 1 },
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
    _S: {
      id: 'sound',
      name: '_S',
      componentType: 'SOUND',
      isBuiltin: true,
      connections: {},
      properties: {},
    },
  };
}

function createCalliopePresets(
  robotId: RobotId,
  stdComponents: Record<string, ConfigComponentInstance>,
): PresetConfiguration[] {
  const callibotComponents: Record<string, ConfigComponentInstance> = {
    ...stdComponents,
    CALLIBOT: {
      id: 'callibot2_bus',
      name: 'C',
      componentType: 'CALLIBOT',
      isBuiltin: false,
      connections: {},
      properties: {},
    },
    M_L: {
      id: 'cb_motor_l',
      name: 'M_L',
      componentType: 'MOTOR',
      isBuiltin: false,
      connections: { PORT: 'MOTOR_L' },
      properties: { MOTOR_DRIVE: 'LEFT' },
    },
    M_R: {
      id: 'cb_motor_r',
      name: 'M_R',
      componentType: 'MOTOR',
      isBuiltin: false,
      connections: { PORT: 'MOTOR_R' },
      properties: { MOTOR_DRIVE: 'RIGHT' },
    },
    U: {
      id: 'cb_ultra',
      name: 'U',
      componentType: 'ULTRASONIC',
      isBuiltin: false,
      connections: { PORT: 'U' },
      properties: {},
    },
    IR_L: {
      id: 'cb_ir_l',
      name: 'IR_L',
      componentType: 'INFRARED',
      isBuiltin: false,
      connections: { PORT: 'IR_L' },
      properties: {},
    },
    IR_R: {
      id: 'cb_ir_r',
      name: 'IR_R',
      componentType: 'INFRARED',
      isBuiltin: false,
      connections: { PORT: 'IR_R' },
      properties: {},
    },
  };

  return [
    {
      id: 'standard',
      name: 'Standard',
      nameI18nKey: 'PRESET_STANDARD',
      descriptionI18nKey: 'PRESET_STANDARD_DESC',
      isDefault: true,
      configuration: {
        robot: robotId,
        presetId: 'standard',
        components: stdComponents,
      },
    },
    {
      id: 'callibot2',
      name: 'Callibot2',
      nameI18nKey: 'PRESET_CALLIBOT2',
      descriptionI18nKey: 'PRESET_CALLIBOT2_DESC',
      isDefault: false,
      chassis: { file: 'callibot2.svg', ids: MOBILE_DIFF_DRIVE_SVG_IDS },
      configuration: {
        robot: robotId,
        presetId: 'callibot2',
        wheelDiameterCm: 4.3,
        trackWidthCm: 9.5,
        components: callibotComponents,
      },
    },
  ];
}

const CALLIOPE_MATRIX: RobotViewMatrix = {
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
};

const CALLIOPE_KEYS: RobotViewKey[] = [
  { ports: ['A'], elementId: 'buttonA' },
  { ports: ['B'], elementId: 'buttonB' },
  { ports: ['A', 'B'], elementId: 'buttonAB' },
];

const CALLIOPE_VIEW: RobotView = {
  file: 'calliope.svg',
  name: 'Calliope mini',
  matrix: CALLIOPE_MATRIX,
  leds: [{ port: '_R', elementId: 'rgbLed' }],
  keys: CALLIOPE_KEYS,
};

const CALLIOPE_V3_VIEW: RobotView = {
  file: 'calliope_v3.svg',
  name: 'Calliope mini V3',
  matrix: CALLIOPE_MATRIX,
  leds: [
    { port: '_R', elementId: 'rgbLed0' },
    { port: '_R', elementId: 'rgbLed1' },
    { port: '_R', elementId: 'rgbLed2' },
  ],
  keys: CALLIOPE_KEYS,
};

function buildCalliopeManifest(id: CalliopeId, displayName: string): RobotPluginManifest {
  const components = createCalliopeBaseComponents();
  const manifest: RobotPluginManifest = {
    id,
    group: 'calliope',
    displayName,
    announcement: 'none',
    targetLanguage: 'cpp',
    codegen: id === 'calliopev3' ? CALLIOPE_V3_CODEGEN : { runtime: 'calliope-mbed' },
    sourceExtension: 'cpp',
    binaryExtension: 'hex',
    compilerFamily: 'mbed-calliope',
    configurationStyle: 'new-visual',
    hasSimulation: true,
    supportsMultiSim: false,
    kinematics: 'stationary',
    supportedExtensions: ['nn', 'pxt'],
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
    robotView: id === 'calliopev3' ? CALLIOPE_V3_VIEW : CALLIOPE_VIEW,
    customCategories: [],
    configBlocks: [
      'robConf_key',
      'robConf_light',
      'robConf_buzzer',
      'robConf_temperature',
      'robConf_rgbledh',
      'robConf_gyro',
      'robConf_compass',
      'robConf_accelerometer',
      'robConf_sound',
      'robConf_motor',
      'robConf_servo',
      'robConf_ultrasonic',
      'robConf_infrared',
      'robConf_callibot2',
      'robConf_digitalin',
      'robConf_analogin',
    ],
    hardware: calliopeHardware(id),
    programmingBlocks: ALL_STANDARD_BLOCKS,
    dataTypes: DATA_TYPES.withImage,
    presetConfigurations: [],
  };

  if (id === 'calliopev3') {
    manifest.announcement = 'new';
    manifest.targetLanguage = 'python';
    manifest.sourceExtension = 'py';
    manifest.compilerFamily = 'mbed-hex-merge';
    components._R.properties.LED_COUNT = 3;
    components.LOGO = {
      id: 'touch_logo',
      name: 'LOGO',
      componentType: 'TOUCH',
      isBuiltin: true,
      connections: { PORT: 'LOGO' },
      properties: {},
    };
  }

  // Presets copy the components, so they are created once all components are final.
  manifest.presetConfigurations = createCalliopePresets(id, components);
  return manifest;
}

export const CALLIOPE_PLATFORMS: RobotPluginManifest[] = [
  buildCalliopeManifest('calliope2017NoBlue', 'Calliope mini 1.3 / 2.0'),
  buildCalliopeManifest('calliope2017', 'Calliope mini 1.3 (Bluetooth)'),
  buildCalliopeManifest('calliope2016', 'Calliope mini 1.0 (2016)'),
  buildCalliopeManifest('calliopev3', 'Calliope mini V3'),
];
