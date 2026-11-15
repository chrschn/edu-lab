import type { RobotPluginManifest, TransportDescriptor } from '@edulab/protocol';
import { ALL_STANDARD_BLOCKS, DATA_TYPES } from '../common_blocks.js';

function buildArduinoAvrManifest(
  id: 'uno' | 'nano' | 'mega',
  displayName: string,
): RobotPluginManifest {
  const stk500: TransportDescriptor = {
    kind: 'webserial-stk500',
    labelI18nKey: 'TRANSPORT_WEBSERIAL_STK500',
    baudRate: 115200,
    boardFqbn: 'arduino:avr:uno',
  };
  const manifest: RobotPluginManifest = {
    id,
    group: 'arduino',
    displayName,
    announcement: 'none',
    targetLanguage: 'cpp',
    sourceExtension: 'cpp',
    binaryExtension: 'hex',
    compilerFamily: 'avr',
    configurationStyle: 'new-visual',
    hasSimulation: false,
    supportsMultiSim: false,
    kinematics: 'none',
    supportedExtensions: ['nn'],
    transports: [
      stk500,
      {
        kind: 'token-daemon',
        labelI18nKey: 'TRANSPORT_TOKEN_DAEMON',
      },
    ],
    customCategories: [],
    configBlocks: [
      'robConf_led',
      'robConf_rgbled',
      'robConf_buzzer',
      'robConf_relay',
      'robConf_motor',
      'robConf_servo',
      'robConf_stepmotor',
      'robConf_lcd',
      'robConf_lcdi2c',
      'robConf_key',
      'robConf_light',
      'robConf_infrared',
      'robConf_temperature',
      'robConf_ultrasonic',
      'robConf_potentiometer',
      'robConf_Drop',
      'robConf_pulse',
      'robConf_humidity',
      'robConf_motion',
      'robConf_encoder',
      'robConf_digitalout',
      'robConf_analogout',
      'robConf_digitalin',
      'robConf_analogin',
    ],
    programmingBlocks: ALL_STANDARD_BLOCKS,
    dataTypes: DATA_TYPES.standard,
    presetConfigurations: [
      {
        id: 'standard',
        name: 'Standard',
        nameI18nKey: 'PRESET_STANDARD',
        isDefault: true,
        configuration: {
          robot: id,
          presetId: 'standard',
          components: {
            L: {
              id: 'builtin_led',
              name: 'L',
              componentType: 'LED',
              isBuiltin: false,
              connections: { PORT: '13' },
              properties: {},
            },
          },
        },
      },
    ],
  };

  switch (id) {
    case 'nano':
      stk500.baudRate = 57600;
      stk500.boardFqbn = 'arduino:avr:nano';
      break;
    case 'mega':
      stk500.boardFqbn = 'arduino:avr:mega';
      break;
  }
  return manifest;
}

export const ARDUINO_PLATFORMS: RobotPluginManifest[] = [
  buildArduinoAvrManifest('uno', 'Arduino Uno'),
  buildArduinoAvrManifest('nano', 'Arduino Nano'),
  buildArduinoAvrManifest('mega', 'Arduino Mega 2560'),
  {
    id: 'nano33ble',
    group: 'nano33ble',
    displayName: 'Arduino Nano 33 BLE',
    announcement: 'none',
    targetLanguage: 'cpp',
    sourceExtension: 'cpp',
    binaryExtension: 'bin',
    compilerFamily: 'arm-esp32',
    configurationStyle: 'new-visual',
    hasSimulation: false,
    supportsMultiSim: false,
    kinematics: 'none',
    supportedExtensions: ['nn'],
    transports: [
      {
        kind: 'webserial-bossa',
        labelI18nKey: 'TRANSPORT_WEBSERIAL_BOSSA',
        baudRate: 115200,
        boardFqbn: 'arduino:mbed_nano:nano33ble',
      },
      {
        kind: 'token-daemon',
        labelI18nKey: 'TRANSPORT_TOKEN_DAEMON',
      },
    ],
    customCategories: [],
    configBlocks: [
      'robConf_led',
      'robConf_rgbled',
      'robConf_buzzer',
      'robConf_servo',
      'robConf_ultrasonic',
      'robConf_lsm9ds1',
      'robConf_apds9960',
      'robConf_lps22hb',
      'robConf_hts221',
    ],
    programmingBlocks: ALL_STANDARD_BLOCKS,
    dataTypes: DATA_TYPES.standard,
    presetConfigurations: [
      {
        id: 'standard',
        name: 'Standard',
        nameI18nKey: 'PRESET_STANDARD',
        isDefault: true,
        configuration: {
          robot: 'nano33ble',
          presetId: 'standard',
          components: {
            L: {
              id: 'builtin_led',
              name: 'L',
              componentType: 'LED',
              isBuiltin: true,
              connections: { PORT: '13' },
              properties: {},
            },
          },
        },
      },
    ],
  },
];
