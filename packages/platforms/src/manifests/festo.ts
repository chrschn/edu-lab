import type {
  CodegenProfile,
  ConfigComponentInstance,
  HardwareCatalogue,
  RobotPluginManifest,
} from '@edulab/protocol';
import { ALL_STANDARD_BLOCKS, DATA_TYPES } from '../common_blocks.js';
import { builtinType, connectors, onboardConnectors, singleConnectorType } from '../hardware.js';

/** The Bionics4Education kit has a built-in LED and servo ports 1 to 4. */
const FESTO_V1_HARDWARE: HardwareCatalogue = {
  connectors: [
    ...connectors(['1', '2', '3', '4'], (id) => `Servo ${id}`, 'port', ['servo']),
    ...onboardConnectors([['LED_BUILTIN', 'Built-in LED', 'CONNECTOR_LED_BUILTIN']], ['led']),
  ],
  componentTypes: [
    singleConnectorType('LED', 'ACTION', ['led'], {
      default: 'LED_BUILTIN',
      legacyBlockTypes: ['robConf_led'],
      legacyKeys: ['INPUT'],
    }),
    singleConnectorType('SERVO', 'ACTION', ['servo'], {
      default: '1',
      legacyBlockTypes: ['robConf_servo'],
      legacyKeys: ['PULSE'],
    }),
  ],
};

/** The Bionic Flower has its LEDs, stepper motor and light sensor built in, and two touch pads. */
const FESTO_FLOWER_HARDWARE: HardwareCatalogue = {
  connectors: onboardConnectors(
    [
      ['PAD1', 'Touch pad 1', 'CONNECTOR_PAD1'],
      ['PAD2', 'Touch pad 2', 'CONNECTOR_PAD2'],
    ],
    ['pad'],
  ),
  componentTypes: [
    singleConnectorType('TOUCH', 'SENSORS', ['pad'], {
      default: 'PAD1',
      legacyBlockTypes: ['robConf_touch'],
      legacyKeys: ['TOUCHED'],
    }),
    builtinType('RGBLED', ['robConf_rgbled']),
    builtinType('MOTOR', ['robConf_stepmotor']),
    builtinType('LIGHT', ['robConf_light']),
  ],
};

/** The Bionics Kit V2 has servo sockets S1 to S4 and a built-in LED strip. */
const FESTO_V2_HARDWARE: HardwareCatalogue = {
  connectors: connectors(['S1', 'S2', 'S3', 'S4'], (id) => `Servo ${id}`, 'port', ['servo']),
  componentTypes: [
    singleConnectorType('SERVO', 'ACTION', ['servo'], { legacyBlockTypes: ['robConf_servo'] }),
    builtinType('RGBLED', ['robConf_rgbled']),
  ],
};

/** The on-board hardware the generated code initialises. */
const FESTO_CODEGEN: Record<'festobionic' | 'festobionicflower' | 'festobionicv2', CodegenProfile> =
  {
    festobionic: { runtime: 'festo-esp32', defaultServoPin: '25' },
    festobionicflower: {
      runtime: 'festo-esp32',
      neopixel: { count: 5, pin: 16 },
      defaultServoPin: '25',
    },
    festobionicv2: {
      runtime: 'festo-esp32',
      neopixel: { count: 5, pin: 13 },
      powerEnablePin: 33,
      servoPins: {
        S1: '14',
        S2: '27',
        S3: '26',
        S4: '25',
        '1': '14',
        '2': '27',
        '3': '26',
        '4': '25',
      },
    },
  };

/** All Festo boards are ESP32-based and flashed the same way; they differ in their components. */
function buildFestoManifest(
  id: 'festobionic' | 'festobionicflower' | 'festobionicv2',
  displayName: string,
): RobotPluginManifest {
  const components: Record<string, ConfigComponentInstance> = {};
  const preset = {
    id: 'standard',
    name: 'Standard',
    nameI18nKey: 'PRESET_STANDARD',
    isDefault: true,
    configuration: {
      robot: id,
      presetId: 'standard',
      components,
    },
  };
  const manifest: RobotPluginManifest = {
    id,
    group: id,
    displayName,
    announcement: 'none',
    targetLanguage: 'cpp',
    codegen: FESTO_CODEGEN[id],
    sourceExtension: 'cpp',
    binaryExtension: 'bin',
    compilerFamily: 'arm-esp32',
    configurationStyle: 'new-visual',
    hasSimulation: false,
    supportsMultiSim: false,
    kinematics: 'none',
    supportedExtensions: [],
    transports: [
      {
        kind: 'webserial-esptool',
        labelI18nKey: 'TRANSPORT_WEBSERIAL_ESPTOOL',
        baudRate: 921600,
        boardFqbn: 'esp32:esp32:esp32',
      },
      {
        kind: 'token-daemon',
        labelI18nKey: 'TRANSPORT_TOKEN_DAEMON',
      },
    ],
    customCategories: [],
    configBlocks: [],
    programmingBlocks: ALL_STANDARD_BLOCKS,
    dataTypes: DATA_TYPES.standard,
    presetConfigurations: [preset],
  };

  switch (id) {
    case 'festobionic':
      manifest.configBlocks = ['robConf_led', 'robConf_servo'];
      manifest.hardware = FESTO_V1_HARDWARE;
      components.L = {
        id: 'led_l',
        name: 'L',
        componentType: 'LED',
        isBuiltin: true,
        connections: { PORT: 'LED_BUILTIN' },
        properties: {},
      };
      components.S = {
        id: 'servo_1',
        name: 'S',
        componentType: 'SERVO',
        isBuiltin: false,
        connections: { PORT: '1' },
        properties: {},
      };
      break;
    case 'festobionicflower':
      manifest.configBlocks = [
        'robConf_rgbled',
        'robConf_stepmotor',
        'robConf_touch',
        'robConf_light',
      ];
      manifest.hardware = FESTO_FLOWER_HARDWARE;
      components.R = {
        id: 'flower_rgb',
        name: 'R',
        componentType: 'RGBLED',
        isBuiltin: true,
        connections: {},
        properties: {},
      };
      components.S = {
        id: 'flower_step',
        name: 'S',
        componentType: 'MOTOR',
        isBuiltin: true,
        connections: {},
        properties: {},
      };
      break;
    // NEW: Festo Bionics Kit V2 (Issue #1753 & Festo DIY V2 Documentation)
    case 'festobionicv2':
      manifest.group = 'festobionic';
      manifest.announcement = 'new';
      manifest.configBlocks = [
        'robConf_rgbled',
        'robConf_servo',
        'robConf_ultrasonic',
        'robConf_light',
        'robConf_touch',
        'robConf_digitalin',
        'robConf_analogin',
      ];
      manifest.hardware = FESTO_V2_HARDWARE;
      preset.name = 'Festo Bionics Kit V2';
      preset.nameI18nKey = 'PRESET_FESTO_V2';
      components.R = {
        id: 'festo_v2_rgb',
        name: 'R',
        componentType: 'RGBLED',
        isBuiltin: true,
        connections: {},
        properties: { LED_COUNT: 5 },
      };
      components.S1 = {
        id: 'festo_v2_s1',
        name: 'S1',
        componentType: 'SERVO',
        isBuiltin: false,
        connections: { PORT: 'S1' },
        properties: {},
      };
      components.S2 = {
        id: 'festo_v2_s2',
        name: 'S2',
        componentType: 'SERVO',
        isBuiltin: false,
        connections: { PORT: 'S2' },
        properties: {},
      };
      components.S3 = {
        id: 'festo_v2_s3',
        name: 'S3',
        componentType: 'SERVO',
        isBuiltin: false,
        connections: { PORT: 'S3' },
        properties: {},
      };
      components.S4 = {
        id: 'festo_v2_s4',
        name: 'S4',
        componentType: 'SERVO',
        isBuiltin: false,
        connections: { PORT: 'S4' },
        properties: {},
      };
      break;
  }
  return manifest;
}

export const FESTO_PLATFORMS: RobotPluginManifest[] = [
  buildFestoManifest('festobionic', 'Festo Bionics4Education Kit V1'),
  buildFestoManifest('festobionicflower', 'Festo Bionic Flower'),
  buildFestoManifest('festobionicv2', 'Festo Bionics4Education Kit V2'),
];
