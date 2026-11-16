import type {
  ConfigComponentInstance,
  PresetConfiguration,
  HardwareCatalogue,
  RobotPluginManifest,
} from '@edulab/protocol';
import { ALL_STANDARD_BLOCKS, DATA_TYPES } from '../common_blocks.js';
import { builtinType, connectors, onboardConnectors, singleConnectorType } from '../hardware.js';
import {
  TRANSPORTS,
  builtinComponent,
  presetComponent,
  standardPreset,
} from '../manifest_builders.js';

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

type FestoId = 'festobionic' | 'festobionicflower' | 'festobionicv2';

/** What distinguishes the Festo boards: their hardware, code and preset components. */
interface FestoVariant {
  manifest: Pick<RobotPluginManifest, 'codegen' | 'configBlocks' | 'hardware'> &
    Partial<Pick<RobotPluginManifest, 'group' | 'announcement'>>;
  preset?: Pick<PresetConfiguration, 'name' | 'nameI18nKey'>;
  components: Record<string, ConfigComponentInstance>;
}

const FESTO_VARIANTS: Record<FestoId, FestoVariant> = {
  festobionic: {
    manifest: {
      codegen: { runtime: 'festo-esp32', defaultServoPin: '25' },
      configBlocks: ['robConf_led', 'robConf_servo'],
      hardware: FESTO_V1_HARDWARE,
    },
    components: {
      L: builtinComponent('L', 'led_l', 'LED', { PORT: 'LED_BUILTIN' }),
      S: presetComponent('S', 'servo_1', 'SERVO', { PORT: '1' }),
    },
  },
  festobionicflower: {
    manifest: {
      codegen: {
        runtime: 'festo-esp32',
        neopixel: { count: 5, pin: 16 },
        defaultServoPin: '25',
      },
      configBlocks: ['robConf_rgbled', 'robConf_stepmotor', 'robConf_touch', 'robConf_light'],
      hardware: FESTO_FLOWER_HARDWARE,
    },
    components: {
      R: builtinComponent('R', 'flower_rgb', 'RGBLED'),
      S: builtinComponent('S', 'flower_step', 'MOTOR'),
    },
  },
  festobionicv2: {
    manifest: {
      group: 'festobionic',
      announcement: 'new',
      codegen: {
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
      configBlocks: [
        'robConf_rgbled',
        'robConf_servo',
        'robConf_ultrasonic',
        'robConf_light',
        'robConf_touch',
        'robConf_digitalin',
        'robConf_analogin',
      ],
      hardware: FESTO_V2_HARDWARE,
    },
    preset: { name: 'Festo Bionics Kit V2', nameI18nKey: 'PRESET_FESTO_V2' },
    components: {
      R: builtinComponent('R', 'festo_v2_rgb', 'RGBLED', {}, { LED_COUNT: 5 }),
      S1: presetComponent('S1', 'festo_v2_s1', 'SERVO', { PORT: 'S1' }),
      S2: presetComponent('S2', 'festo_v2_s2', 'SERVO', { PORT: 'S2' }),
      S3: presetComponent('S3', 'festo_v2_s3', 'SERVO', { PORT: 'S3' }),
      S4: presetComponent('S4', 'festo_v2_s4', 'SERVO', { PORT: 'S4' }),
    },
  },
};

/** All Festo boards are ESP32-based and flashed the same way; they differ in their components. */
function buildFestoManifest(id: FestoId, displayName: string): RobotPluginManifest {
  const variant = FESTO_VARIANTS[id];
  return {
    id,
    group: id,
    displayName,
    announcement: 'none',
    targetLanguage: 'cpp',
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
      TRANSPORTS.tokenDaemon,
    ],
    customCategories: [],
    programmingBlocks: ALL_STANDARD_BLOCKS,
    dataTypes: DATA_TYPES.standard,
    ...variant.manifest,
    presetConfigurations: [{ ...standardPreset(id, variant.components), ...variant.preset }],
  };
}

export const FESTO_PLATFORMS: RobotPluginManifest[] = [
  buildFestoManifest('festobionic', 'Festo Bionics4Education Kit V1'),
  buildFestoManifest('festobionicflower', 'Festo Bionic Flower'),
  buildFestoManifest('festobionicv2', 'Festo Bionics4Education Kit V2'),
];
