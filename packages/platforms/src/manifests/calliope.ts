import type {
  CodegenProfile,
  ComponentPropertyDef,
  ConfigComponentInstance,
  Connector,
  HardwareCatalogue,
  PresetConfiguration,
  RobotId,
  RobotPluginManifest,
  RobotView,
  RobotViewPin,
} from '@edulab/protocol';
import { ALL_STANDARD_BLOCKS, DATA_TYPES } from '../common_blocks.js';
import {
  AB_BUTTONS,
  LOGO_CONNECTOR,
  LOGO_TOUCH_TYPE,
  builtinType,
  connectors,
  onboardConnectors,
  onboardKeysType,
  pinConnectors,
  singleConnectorType,
} from '../hardware.js';
import { MBED_KEYS, MBED_MATRIX, mbedBoardComponents } from './mbed_boards.js';
import { CALLIBOT_SVG_IDS, STATIONARY_BOARD_SVG_IDS } from '../svg_ids.js';
import { TRANSPORTS, builtinComponent, presetComponent } from '../manifest_builders.js';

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
  features: [
    'volume',
    'sound-files',
    'sound-expressions',
    'speaker-switch',
    'board-sensors',
    'led-slots',
    'type-casts',
    'radio',
    'motor-pair',
    'display-switch',
    'calliope-addons',
  ],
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

/** The gain and integration time of a TCS3472 colour sensor, as the legacy lab offered them. */
const TCS3472_PROPERTIES: ComponentPropertyDef[] = [
  {
    key: 'GAIN',
    labelI18nKey: 'CONFIGURATION_GAIN',
    options: ['1X', '4X', '16X', '60X'].map((value) => ({
      value,
      labelI18nKey: `CONFIGURATION_GAIN_${value}`,
    })),
    default: '1X',
  },
  {
    key: 'I_TIME',
    labelI18nKey: 'CONFIGURATION_I_TIME',
    options: ['2_4MS', '24MS', '50MS', '101MS', '154MS', '700MS'].map((value) => ({
      value,
      labelI18nKey: `CONFIGURATION_I_TIME_${value}`,
    })),
    default: '2_4MS',
  },
];

function calliopeHardware(id: CalliopeId): HardwareCatalogue {
  const pins = pinConnectors(CALLIOPE_PINS, CALLIOPE_ANALOG_PINS);
  // A1 is the Grove socket; legacy XML named it 1 for some sensors.
  const a1 = pins.find((pin) => pin.id === '5');
  if (a1) Object.assign(a1, { provides: [...a1.provides, 'grove'], legacyIds: ['1'] });
  // A0 is the I2C socket, which legacy XML names A0.
  const a0 = pins.find((pin) => pin.id === '4');
  if (a0) Object.assign(a0, { provides: [...a0.provides, 'i2c'], legacyIds: ['A0'] });
  const v3 = id === 'calliopev3';
  return {
    connectors: [
      ...pins,
      ...connectors(['A', 'B'], (port) => `Motor ${port}`, 'port', ['motor']),
      ...onboardConnectors(v3 ? [...AB_BUTTONS, LOGO_CONNECTOR] : AB_BUTTONS, ['key']),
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
      ...onboardConnectors(
        [
          ['RGBLED_LF', 'Calli:bot front left RGB LED', 'CONNECTOR_CALLIBOT_RGBLED_LF'],
          ['RGBLED_RF', 'Calli:bot front right RGB LED', 'CONNECTOR_CALLIBOT_RGBLED_RF'],
          ['RGBLED_LR', 'Calli:bot rear left RGB LED', 'CONNECTOR_CALLIBOT_RGBLED_LR'],
          ['RGBLED_RR', 'Calli:bot rear right RGB LED', 'CONNECTOR_CALLIBOT_RGBLED_RR'],
        ],
        ['callibot-rgbled'],
      ),
      ...onboardConnectors(
        [
          ['LED_L', 'Calli:bot left LED', 'CONNECTOR_CALLIBOT_LED_L'],
          ['LED_R', 'Calli:bot right LED', 'CONNECTOR_CALLIBOT_LED_R'],
        ],
        ['callibot-led'],
      ),
      ...onboardConnectors(
        [
          ['KEY_FL', 'Calli:bot left bumper', 'CONNECTOR_CALLIBOT_KEY_FL'],
          ['KEY_FR', 'Calli:bot right bumper', 'CONNECTOR_CALLIBOT_KEY_FR'],
        ],
        ['callibot-key'],
      ),
      ...onboardConnectors(
        [
          ['SERVO_S1', 'Calli:bot servo S1', 'CONNECTOR_CALLIBOT_SERVO_S1'],
          ['SERVO_S2', 'Calli:bot servo S2', 'CONNECTOR_CALLIBOT_SERVO_S2'],
        ],
        ['callibot-servo'],
      ),
    ],
    componentTypes: [
      singleConnectorType('MOTOR', 'ACTION', ['motor', 'callibot-motor'], {
        legacyBlockTypes: ['robConf_motor', 'robConf_motorc'],
        legacyKeys: ['PIN1'],
      }),
      singleConnectorType('SERVO', 'ACTION', ['analog', 'callibot-servo'], {
        legacyBlockTypes: ['robConf_servo', 'robConf_servoc'],
        legacyKeys: ['PIN1'],
      }),
      singleConnectorType('LED', 'ACTION', ['callibot-led'], {
        legacyBlockTypes: ['robConf_led'],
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
      // The Grove modules, which the runtimes drive on the pins of their socket.
      singleConnectorType('LEDBAR', 'ACTION', ['grove'], {
        default: '5',
        legacyBlockTypes: ['robConf_ledbar'],
        legacyKeys: ['PIN1'],
      }),
      singleConnectorType('FOURDIGITDISPLAY', 'ACTION', ['grove'], {
        default: '5',
        legacyBlockTypes: ['robConf_fourdigitdisplay'],
        legacyKeys: ['PIN1'],
      }),
      {
        type: 'CALLIBOT',
        group: 'ACTION',
        legacyBlockTypes: ['robConf_callibot2', 'robConf_callibot'],
        maxCount: 1,
        slots: [],
        parts: [
          'DIFFERENTIALDRIVE',
          'MOTOR',
          'RGBLED',
          'LED',
          'ULTRASONIC',
          'INFRARED',
          'KEYS',
          'SERVO',
        ],
      },
      singleConnectorType('ULTRASONIC', 'SENSORS', ['grove', 'callibot-ultrasonic'], {
        default: '5',
        legacyBlockTypes: ['robConf_ultrasonic', 'robConf_ultrasonicc'],
        legacyKeys: ['PIN1'],
      }),
      singleConnectorType('INFRARED', 'SENSORS', ['callibot-infrared'], {
        legacyBlockTypes: ['robConf_infrared'],
      }),
      singleConnectorType('HUMIDITY', 'SENSORS', ['grove'], {
        default: '5',
        legacyBlockTypes: ['robConf_humidity'],
        legacyKeys: ['PIN1'],
      }),
      singleConnectorType('MOISTURE', 'SENSORS', ['grove'], {
        default: '5',
        legacyBlockTypes: ['robConf_moisture'],
        legacyKeys: ['PIN1'],
      }),
      singleConnectorType('TCS3472', 'SENSORS', ['i2c'], {
        default: '4',
        legacyBlockTypes: ['robConf_colourtcs3472'],
        legacyKeys: ['PIN1'],
        properties: TCS3472_PROPERTIES,
      }),
      singleConnectorType('DIGITALOUT', 'SENSORS', ['digital'], {
        legacyBlockTypes: ['robConf_digitalout'],
        legacyKeys: ['PIN1'],
      }),
      singleConnectorType('ANALOGOUT', 'SENSORS', ['analog'], {
        legacyBlockTypes: ['robConf_analogout'],
        legacyKeys: ['PIN1'],
      }),
      onboardKeysType(['robConf_key', 'robConf_keyc'], ['key', 'callibot-key']),
      ...(v3 ? [LOGO_TOUCH_TYPE] : []),
      builtinType('DISPLAY'),
      builtinType('LIGHT', ['robConf_light']),
      builtinType('TEMPERATURE', ['robConf_temperature']),
      builtinType('BUZZER', ['robConf_buzzer']),
      // The board's own RGB LED has no connector; those of the Calli:bot have one each.
      {
        type: 'RGBLED',
        builtin: true,
        legacyBlockTypes: ['robConf_rgbledh', 'robConf_rgbled', 'robConf_rgbLedhp'],
        slots: [{ key: 'PORT', requires: ['callibot-rgbled'], optional: true }],
      },
      builtinType('GYRO', ['robConf_gyro']),
      builtinType('COMPASS', ['robConf_compass']),
      builtinType('ACCELEROMETER', ['robConf_accelerometer']),
      builtinType('SOUND', ['robConf_sound']),
    ],
  };
}

function createCalliopeBaseComponents(): Record<string, ConfigComponentInstance> {
  return {
    ...mbedBoardComponents(),
    _B: builtinComponent('_B', 'buzzer', 'BUZZER'),
    _R: builtinComponent('_R', 'rgb', 'RGBLED', {}, { LED_COUNT: 1 }),
    _S: builtinComponent('_S', 'sound', 'SOUND'),
  };
}

function createCalliopePresets(
  robotId: RobotId,
  stdComponents: Record<string, ConfigComponentInstance>,
): PresetConfiguration[] {
  const callibotComponents: Record<string, ConfigComponentInstance> = {
    ...stdComponents,
    CALLIBOT: presetComponent('C', 'callibot2_bus', 'CALLIBOT'),
    M_L: presetComponent(
      'M_L',
      'cb_motor_l',
      'MOTOR',
      { PORT: 'MOTOR_L' },
      { MOTOR_DRIVE: 'LEFT' },
    ),
    M_R: presetComponent(
      'M_R',
      'cb_motor_r',
      'MOTOR',
      { PORT: 'MOTOR_R' },
      { MOTOR_DRIVE: 'RIGHT' },
    ),
    U: presetComponent('U', 'cb_ultra', 'ULTRASONIC', { PORT: 'U' }),
    IR_L: presetComponent('IR_L', 'cb_ir_l', 'INFRARED', { PORT: 'IR_L' }),
    IR_R: presetComponent('IR_R', 'cb_ir_r', 'INFRARED', { PORT: 'IR_R' }),
    R_LF: presetComponent('R_LF', 'cb_rgb_lf', 'RGBLED', { PORT: 'RGBLED_LF' }),
    R_RF: presetComponent('R_RF', 'cb_rgb_rf', 'RGBLED', { PORT: 'RGBLED_RF' }),
    R_LR: presetComponent('R_LR', 'cb_rgb_lr', 'RGBLED', { PORT: 'RGBLED_LR' }),
    R_RR: presetComponent('R_RR', 'cb_rgb_rr', 'RGBLED', { PORT: 'RGBLED_RR' }),
    L_L: presetComponent('L_L', 'cb_led_l', 'LED', { PORT: 'LED_L' }),
    L_R: presetComponent('L_R', 'cb_led_r', 'LED', { PORT: 'LED_R' }),
    K_L: presetComponent('K_L', 'cb_key_l', 'KEYS', { PORT: 'KEY_FL' }),
    K_R: presetComponent('K_R', 'cb_key_r', 'KEYS', { PORT: 'KEY_FR' }),
    S1: presetComponent('S1', 'cb_servo_1', 'SERVO', { PORT: 'SERVO_S1' }),
    S2: presetComponent('S2', 'cb_servo_2', 'SERVO', { PORT: 'SERVO_S2' }),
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
      chassis: { file: 'callibot2.svg', ids: CALLIBOT_SVG_IDS },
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

/** The touch areas of the pins 0 to 3, each touched together with the minus pin. */
const CALLIOPE_TOUCH_PINS: RobotViewPin[] = ['0', '1', '2', '3'].map((port) => ({
  port,
  elementId: `pinTouch${port}`,
  groundElementId: 'pinTouchMinus',
}));

const CALLIOPE_VIEW: RobotView = {
  file: 'calliope.svg',
  name: 'Calliope mini',
  matrix: MBED_MATRIX,
  leds: [{ port: '_R', elementId: 'rgbLed' }],
  keys: MBED_KEYS,
  pins: CALLIOPE_TOUCH_PINS,
};

const CALLIOPE_V3_VIEW: RobotView = {
  file: 'calliope_v3.svg',
  name: 'Calliope mini V3',
  matrix: MBED_MATRIX,
  leds: [
    { port: '_R', elementId: 'rgbLed0', slot: '0' },
    { port: '_R', elementId: 'rgbLed1', slot: '1' },
    { port: '_R', elementId: 'rgbLed2', slot: '2' },
  ],
  keys: MBED_KEYS,
  pins: [...CALLIOPE_TOUCH_PINS, { port: 'LOGO', elementId: 'logo' }],
};

/** The Calliope mini V3 runs MicroPython and has three RGB LEDs and a touch logo. */
const CALLIOPE_V3: Partial<RobotPluginManifest> = {
  announcement: 'new',
  targetLanguage: 'python',
  codegen: CALLIOPE_V3_CODEGEN,
  sourceExtension: 'py',
  compilerFamily: 'mbed-hex-merge',
  transports: [TRANSPORTS.daplink, TRANSPORTS.fileDownload],
  robotView: CALLIOPE_V3_VIEW,
};

function buildCalliopeManifest(id: CalliopeId, displayName: string): RobotPluginManifest {
  const v3 = id === 'calliopev3';
  const bluetooth = id === 'calliope2017';
  const base = createCalliopeBaseComponents();
  const components: Record<string, ConfigComponentInstance> = v3
    ? {
        ...base,
        _R: builtinComponent('_R', 'rgb', 'RGBLED', {}, { LED_COUNT: 3 }),
        LOGO: builtinComponent('LOGO', 'touch_logo', 'TOUCH', { PORT: 'LOGO' }),
      }
    : base;
  return {
    id,
    group: 'calliope',
    displayName,
    announcement: 'none',
    targetLanguage: 'cpp',
    codegen: {
      runtime: 'calliope-mbed',
      // The Bluetooth firmware of the Calliope mini 1.3 leaves no room for the radio.
      features: [
        'display-brightness',
        'board-sensors',
        'type-casts',
        'motor-pair',
        'display-switch',
        'calliope-addons',
        ...(bluetooth ? [] : ['radio' as const]),
      ],
    },
    sourceExtension: 'cpp',
    binaryExtension: 'hex',
    compilerFamily: 'mbed-calliope',
    configurationStyle: 'new-visual',
    hasSimulation: true,
    supportsMultiSim: false,
    kinematics: 'stationary',
    hardwareNotes: [
      'The 5×5 LED display shows images and text in a single colour, with brightness 0 to 9.',
      'The RGB LED is a separate light next to it: it can light in any colour, but it cannot colour the display or an image.',
    ],
    supportedExtensions: ['nn', 'pxt'],
    transports: [TRANSPORTS.daplinkHid, TRANSPORTS.daplink, TRANSPORTS.fileDownload],
    chassis: { file: 'stationary_board.svg', ids: STATIONARY_BOARD_SVG_IDS },
    robotView: CALLIOPE_VIEW,
    boardSimulation: true,
    customCategories: [],
    hardware: calliopeHardware(id),
    programmingBlocks: ALL_STANDARD_BLOCKS,
    dataTypes: DATA_TYPES.withImage,
    presetConfigurations: createCalliopePresets(id, components),
    ...(v3 ? CALLIOPE_V3 : {}),
  };
}

export const CALLIOPE_PLATFORMS: RobotPluginManifest[] = [
  buildCalliopeManifest('calliope2017NoBlue', 'Calliope mini 1.3 / 2.0'),
  buildCalliopeManifest('calliope2017', 'Calliope mini 1.3 (Bluetooth)'),
  buildCalliopeManifest('calliope2016', 'Calliope mini 1.0 (2016)'),
  buildCalliopeManifest('calliopev3', 'Calliope mini V3'),
];
