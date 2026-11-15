import type { ConfigComponentInstance, RobotPluginManifest } from '@edulab/protocol';
import { ALL_STANDARD_BLOCKS, DATA_TYPES } from '../common_blocks.js';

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
      components.R = {
        id: 'flower_rgb',
        name: 'R',
        componentType: 'RGBLED',
        isBuiltin: true,
        connections: { PORT: '16' },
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
      preset.name = 'Festo Bionics Kit V2';
      preset.nameI18nKey = 'PRESET_FESTO_V2';
      components.R = {
        id: 'festo_v2_rgb',
        name: 'R',
        componentType: 'RGBLED',
        isBuiltin: true,
        connections: { PORT: '13' },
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
