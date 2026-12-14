import type {
  ConfigComponentInstance,
  IspTarget,
  RobotPluginManifest,
  TransportDescriptor,
} from '@edulab/protocol';
import {
  ALL_STANDARD_BLOCKS,
  COLOUR_PALETTES,
  DATA_TYPES,
  withColourPalette,
  withoutTextAndListBlocks,
} from '../common_blocks.js';
import { ISP_ATMEGA328PB } from '../avr_targets.js';
import { STATIONARY_BOARD_SVG_IDS } from '../svg_ids.js';
import { TRANSPORTS, builtinComponent, standardPreset } from '../manifest_builders.js';

/**
 * BOB3 and ROB3RTA share the library and the ProgBob adapter. The ROB3RTA has touch pads on its
 * ears and wheels instead of arms, and two white LEDs on its belly.
 */
/** The light of the ROB3RTA's white belly LEDs. */
const WHITE_LED = '#fffbe6';

const BOB3_VARIANTS: Record<
  'bob3' | 'rob3rta',
  {
    manifest: Partial<
      Pick<
        RobotPluginManifest,
        'hasSimulation' | 'boardSimulation' | 'chassis' | 'robotView' | 'portLabels'
      >
    >;
    components: Record<string, ConfigComponentInstance>;
    /** The microcontroller that the ProgBob flashes; BOB3 has none yet, as it has no compiler. */
    isp?: IspTarget;
  }
> = {
  bob3: {
    manifest: {},
    components: {
      ARM_1: builtinComponent('ARM_1', 'arm1', 'TOUCH'),
      ARM_2: builtinComponent('ARM_2', 'arm2', 'TOUCH'),
    },
  },
  rob3rta: {
    manifest: {
      hasSimulation: true,
      boardSimulation: true,
      chassis: { file: 'stationary_board.svg', ids: STATIONARY_BOARD_SVG_IDS },
      // Port 1 (EYE_1, EAR_1, LED_3) is the robot's left, on the viewer's right.
      robotView: {
        file: 'rob3rta.svg',
        name: 'ROB3RTA',
        leds: [
          { port: 'EYE_1', elementId: 'eye1' },
          { port: 'EYE_2', elementId: 'eye2' },
          { port: 'LED_3', elementId: 'led3', color: WHITE_LED },
          { port: 'LED_4', elementId: 'led4', color: WHITE_LED },
        ],
        pins: [
          { port: 'EAR_1', elementId: 'ear1' },
          { port: 'EAR_2', elementId: 'ear2' },
          { port: 'WHEEL_A', elementId: 'wheelA' },
          { port: 'WHEEL_B', elementId: 'wheelB' },
          { port: 'WHEEL_C', elementId: 'wheelC' },
          { port: 'WHEEL_D', elementId: 'wheelD' },
        ],
      },
      // The RGB LEDs sit where the ears are, the white ones on the belly.
      portLabels: {
        EYE_1: '%{BKY_NAO_LED_HEAD} %{BKY_RIGHT}',
        EYE_2: '%{BKY_NAO_LED_HEAD} %{BKY_LEFT}',
        LED_3: '%{BKY_NAO_PART_BODY} %{BKY_RIGHT}',
        LED_4: '%{BKY_NAO_PART_BODY} %{BKY_LEFT}',
        EAR_1: '%{BKY_PORT_EAR} %{BKY_RIGHT}',
        EAR_2: '%{BKY_PORT_EAR} %{BKY_LEFT}',
        WHEEL_A: '%{BKY_PORT_WHEEL} A',
        WHEEL_B: '%{BKY_PORT_WHEEL} B',
        WHEEL_C: '%{BKY_PORT_WHEEL} C',
        WHEEL_D: '%{BKY_PORT_WHEEL} D',
      },
    },
    components: {
      LED_3: builtinComponent('LED_3', 'led3', 'LED'),
      LED_4: builtinComponent('LED_4', 'led4', 'LED'),
      EAR_1: builtinComponent('EAR_1', 'ear1', 'TOUCH'),
      EAR_2: builtinComponent('EAR_2', 'ear2', 'TOUCH'),
      WHEEL_A: builtinComponent('WHEEL_A', 'wheelA', 'TOUCH'),
      WHEEL_B: builtinComponent('WHEEL_B', 'wheelB', 'TOUCH'),
      WHEEL_C: builtinComponent('WHEEL_C', 'wheelC', 'TOUCH'),
      WHEEL_D: builtinComponent('WHEEL_D', 'wheelD', 'TOUCH'),
    },
    isp: ISP_ATMEGA328PB,
  },
};

function buildBob3Manifest(id: 'bob3' | 'rob3rta', displayName: string): RobotPluginManifest {
  const variant = BOB3_VARIANTS[id];
  const components: Record<string, ConfigComponentInstance> = {
    EYE_1: builtinComponent('EYE_1', 'eye1', 'RGBLED'),
    EYE_2: builtinComponent('EYE_2', 'eye2', 'RGBLED'),
    IR: builtinComponent('IR', 'ir', 'INFRARED'),
    _T: builtinComponent('_T', 'temp', 'TEMPERATURE'),
    ...variant.components,
  };
  const progbob: TransportDescriptor = {
    kind: 'webserial-progbob',
    labelI18nKey: 'TRANSPORT_WEBSERIAL_PROGBOB',
    usbFilters: [{ vendorId: 0x16c0, productId: 0x0933 }],
    ...(variant.isp && { isp: variant.isp }),
  };
  return {
    id,
    group: id,
    displayName,
    announcement: 'none',
    targetLanguage: 'cpp',
    codegen: {
      runtime: 'nibo',
      nibo: id,
      features: [
        'infrared-reflection',
        'infrared-codes',
        'number-memory',
        'code-pad',
        'white-leds',
      ],
    },
    sourceExtension: 'cpp',
    binaryExtension: 'hex',
    compilerFamily: 'avr',
    configurationStyle: 'fixed',
    hasSimulation: false,
    supportsMultiSim: false,
    kinematics: 'stationary',
    supportedExtensions: ['nn'],
    transports: [progbob, TRANSPORTS.tokenDaemon],
    customCategories: [],
    programmingBlocks: withColourPalette(
      withoutTextAndListBlocks(ALL_STANDARD_BLOCKS),
      COLOUR_PALETTES.bob3,
    ),
    dataTypes: DATA_TYPES.bob3,
    presetConfigurations: [standardPreset(id, components)],
    ...variant.manifest,
  };
}

export const BOB3_PLATFORMS: RobotPluginManifest[] = [
  buildBob3Manifest('bob3', 'BOB3'),
  buildBob3Manifest('rob3rta', 'ROB3RTA'),
];
