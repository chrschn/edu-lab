import type {
  ConfigComponentInstance,
  HardwareCatalogue,
  PresetConfiguration,
  RobotPluginManifest,
} from '@edulab/protocol';
import {
  ALL_STANDARD_BLOCKS,
  COLOUR_PALETTES,
  DATA_TYPES,
  withColourPalette,
  withoutDecimalBlocks,
} from '../common_blocks.js';
import {
  builtinType,
  connectors,
  onboardConnectors,
  onboardKeysType,
  singleConnectorType,
} from '../hardware.js';
import { builtinComponent, presetComponent } from '../manifest_builders.js';
import { MOVE_SVG_IDS } from '../svg_ids.js';

/** The hub's motors A and B are built in; C and D take a motor or the Color & Distance sensor. */
const MOVE_HARDWARE: HardwareCatalogue = {
  connectors: [
    ...connectors(['A', 'B'], (id) => `Motor ${id}`, 'port', ['motor']),
    ...connectors(['C', 'D'], (id) => `Port ${id}`, 'port', ['lpf2']),
    ...onboardConnectors([['CENTER', 'Button', 'CONNECTOR_KEY_CENTER']], ['key']),
  ],
  componentTypes: [
    singleConnectorType('MOTOR', 'ACTION', ['motor', 'lpf2']),
    {
      type: 'DIFFERENTIALDRIVE',
      group: 'ACTION',
      maxCount: 1,
      slots: [
        { key: 'MOTOR_L', references: 'MOTOR', default: 'A' },
        { key: 'MOTOR_R', references: 'MOTOR', default: 'B' },
      ],
    },
    // The BOOST Color & Distance sensor, whose distance is a mode of the colour sensor.
    singleConnectorType('COLOR', 'SENSORS', ['lpf2'], { default: 'C' }),
    onboardKeysType(),
    builtinType('RGBLED'),
    builtinType('ACCELEROMETER'),
  ],
};

/** What every Move hub has: its motors A and B, its button, its light and its tilt sensor. */
const HUB_PARTS: Record<string, ConfigComponentInstance> = {
  A: builtinComponent('A', 'ma', 'MOTOR', { PORT: 'A' }),
  B: builtinComponent('B', 'mb', 'MOTOR', { PORT: 'B' }),
  K: builtinComponent('K', 'key', 'KEYS', { PORT: 'CENTER' }),
  _R: builtinComponent('_R', 'hub_light', 'RGBLED'),
  _A: builtinComponent('_A', 'tilt', 'ACCELEROMETER'),
};

const PRESETS: PresetConfiguration[] = [
  {
    // The Pybricks starter bot: the hub between two wheels, the sensor on an arm at the front.
    id: 'boost',
    name: 'Boost',
    nameI18nKey: 'PRESET_BOOST',
    descriptionI18nKey: 'PRESET_BOOST_DESC',
    isDefault: true,
    configuration: {
      robot: 'movePybricks',
      presetId: 'boost',
      wheelDiameterCm: 3,
      trackWidthCm: 8,
      components: {
        ...HUB_PARTS,
        _D: presetComponent('_D', 'diff', 'DIFFERENTIALDRIVE', { MOTOR_L: 'A', MOTOR_R: 'B' }),
        C: presetComponent('C', 'sc', 'COLOR', { PORT: 'C' }),
        D: presetComponent('D', 'md', 'MOTOR', { PORT: 'D' }),
      },
    },
  },
  {
    id: 'movehub',
    name: 'Move hub',
    nameI18nKey: 'PRESET_MOVEHUB',
    descriptionI18nKey: 'PRESET_MOVEHUB_DESC',
    isDefault: false,
    configuration: {
      robot: 'movePybricks',
      presetId: 'movehub',
      wheelDiameterCm: 3,
      trackWidthCm: 8,
      components: {
        ...HUB_PARTS,
        _D: presetComponent('_D', 'diff', 'DIFFERENTIALDRIVE', { MOTOR_L: 'A', MOTOR_R: 'B' }),
      },
    },
  },
];

export const MOVE_PLATFORMS: RobotPluginManifest[] = [
  {
    id: 'movePybricks',
    group: 'move',
    displayName: 'BOOST Move Hub (Pybricks)',
    announcement: 'none',
    targetLanguage: 'python',
    codegen: {
      runtime: 'pybricks-movehub',
      integersOnly: true,
      features: [
        'motor-regulation',
        'motor-stop-mode',
        'drive-stop-mode',
        'colour-channels',
        'colour-distance',
        'hub-tilt',
        'encoder-distance',
        'sensor-resets',
        'type-casts',
      ],
    },
    sourceExtension: 'py',
    // Programs are compiled to MicroPython bytecode and sent over Bluetooth.
    binaryExtension: 'mpy',
    compilerFamily: 'python-mpy',
    configurationStyle: 'new-visual',
    hasSimulation: true,
    supportsMultiSim: true,
    kinematics: 'differential',
    // The small starter bot fits the half-size test track best.
    simBackgrounds: ['simple_small', 'simple', 'draw', 'roberta', 'rescue', 'blank', 'math'],
    hardwareNotes: [
      'The firmware calculates with whole numbers only: division rounds down, and decimals are not available.',
      'The hub has one button, a light, and a tilt sensor, but no display, no speaker and no gyro.',
      'The Color & Distance sensor measures the distance as 0 (close) to 100 % (far), not in cm.',
    ],
    supportedExtensions: ['nn'],
    // The robot calculates with whole numbers only.
    nnActivations: ['linear'],
    nnIntegersOnly: true,
    transports: [
      {
        kind: 'webble-pybricks',
        labelI18nKey: 'TRANSPORT_WEBBLE_PYBRICKS',
        bleServiceUuids: ['c5f50001-8280-46da-89f4-6d8051e4aeef'],
        supportsInterrupt: true,
      },
    ],
    chassis: { file: 'move.svg', ids: MOVE_SVG_IDS },
    robotView: {
      file: 'move.svg',
      name: 'Move Hub',
      keys: [{ ports: ['K'], elementId: 'button' }],
      leds: [{ port: '_R', elementId: 'light' }],
    },
    customCategories: [],
    hardware: MOVE_HARDWARE,
    programmingBlocks: withoutDecimalBlocks(
      withColourPalette(ALL_STANDARD_BLOCKS, COLOUR_PALETTES.move),
    ),
    dataTypes: DATA_TYPES.standard,
    presetConfigurations: PRESETS,
  },
];
