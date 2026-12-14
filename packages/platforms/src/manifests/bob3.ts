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
import { ISP_ATMEGA328PB, ISP_ATMEGA88 } from '../avr_targets.js';
import { STATIONARY_BOARD_SVG_IDS } from '../svg_ids.js';
import { TRANSPORTS, builtinComponent, standardPreset } from '../manifest_builders.js';

/**
 * BOB3 and ROB3RTA share most of the library and the ProgBob adapter. Both have two RGB LEDs and
 * two white belly LEDs; the BOB3 has arms with three touch zones each, the ROB3RTA touch pads on
 * its ears and wheels.
 */
/** The light of the ROB3RTA's white belly LEDs. */
const WHITE_LED = '#fffbe6';

/** The zones of a BOB3 arm, as suffixes of its touch ports; the arm's own port is any zone. */
const BOB3_ARM_ZONES = ['TOP', 'MIDDLE', 'BOTTOM'] as const;

/** The touch sensors of a BOB3 arm: the whole arm, e.g. `ARM_1`, and each zone, `ARM_1_TOP`. */
function armComponents(arm: string, id: string): Record<string, ConfigComponentInstance> {
  const zones = BOB3_ARM_ZONES.map((zone) => {
    const port = `${arm}_${zone}`;
    return [port, builtinComponent(port, `${id}${zone.toLowerCase()}`, 'TOUCH')] as const;
  });
  return Object.fromEntries([[arm, builtinComponent(arm, id, 'TOUCH')], ...zones]);
}

/** The labels of an arm's touch ports, e.g. "arm right top". */
function armLabels(arm: string, side: string): Record<string, string> {
  const label = `%{BKY_NAO_PART_ARM} ${side}`;
  return {
    [arm]: label,
    [`${arm}_TOP`]: `${label} %{BKY_SENSOR_TOP}`,
    [`${arm}_MIDDLE`]: `${label} %{BKY_CENTER}`,
    [`${arm}_BOTTOM`]: `${label} %{BKY_SENSOR_BOTTOM}`,
  };
}

const BOB3_VARIANTS: Record<
  'bob3' | 'rob3rta',
  {
    manifest: Partial<
      Pick<
        RobotPluginManifest,
        | 'announcement'
        | 'hasSimulation'
        | 'boardSimulation'
        | 'chassis'
        | 'robotView'
        | 'portLabels'
        | 'supportedExtensions'
      >
    >;
    components: Record<string, ConfigComponentInstance>;
    /** The microcontroller that the ProgBob flashes. */
    isp: IspTarget;
  }
> = {
  // Untested on a BOB3: the sides and the arm zones follow the ROB3RTA's, whose pins it shares.
  bob3: {
    manifest: {
      announcement: 'beta',
      // Neural networks don't fit into its 8 KB of flash.
      supportedExtensions: [],
      // Port 1 (EYE_1, ARM_1, LED_3) is the robot's left, on the viewer's right.
      portLabels: {
        EYE_1: '%{BKY_NAO_LED_EYE} %{BKY_RIGHT}',
        EYE_2: '%{BKY_NAO_LED_EYE} %{BKY_LEFT}',
        LED_3: '%{BKY_NAO_PART_BODY} %{BKY_RIGHT}',
        LED_4: '%{BKY_NAO_PART_BODY} %{BKY_LEFT}',
        ...armLabels('ARM_1', '%{BKY_RIGHT}'),
        ...armLabels('ARM_2', '%{BKY_LEFT}'),
      },
    },
    components: {
      LED_3: builtinComponent('LED_3', 'led3', 'LED'),
      LED_4: builtinComponent('LED_4', 'led4', 'LED'),
      ...armComponents('ARM_1', 'arm1'),
      ...armComponents('ARM_2', 'arm2'),
    },
    isp: ISP_ATMEGA88,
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
    isp: variant.isp,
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
