import type { ComponentType, ConfigurationModel, SvgAnchorContract } from '@edulab/protocol';
import { isComponentType } from '@edulab/protocol';

/** Suffix of the ID of a sensor candidate's indicator element. */
export const SENSOR_INDICATOR_SUFFIX = '-indicator';

/**
 * Element ID contracts of the chassis SVGs, whose IDs must all exist in the SVG. Every chassis SVG
 * (checked by `pnpm run validate:svg`):
 * - states the robot's real size as root `width`/`height` in cm, with the `viewBox` aspect ratio;
 * - faces up (−y), turning around the midpoint of its wheels, or the `viewBox` center without;
 * - turns each ultrasonic candidate by a `rotate()`/`matrix()` to the direction it faces;
 * - may hold an element `<candidate>-indicator` inside a sensor candidate, which then alone shows
 *   the sensor's readings and marks where it senses, e.g. for a sensor drawn on its mount.
 */
export const MOBILE_DIFF_DRIVE_SVG_IDS: SvgAnchorContract = {
  chassis: 'robot-chassis',
  wheelLeft: 'wheel-left',
  wheelRight: 'wheel-right',
  display: 'display-screen',
  leds: {
    status: 'led-status',
    rgb0: 'led-rgb-0',
    rgb1: 'led-rgb-1',
    rgb2: 'led-rgb-2',
    rgb3: 'led-rgb-3',
  },
  pins: {},
  sensorMounts: {
    ULTRASONIC: {
      candidates: [
        'sensor-ultrasonic-center',
        'sensor-ultrasonic-left',
        'sensor-ultrasonic-right',
        'sensor-ultrasonic-rear',
      ],
      cardinalityMap: {
        '1': ['sensor-ultrasonic-center'],
        '2': ['sensor-ultrasonic-left', 'sensor-ultrasonic-right'],
        '3': ['sensor-ultrasonic-left', 'sensor-ultrasonic-center', 'sensor-ultrasonic-right'],
        '4': [
          'sensor-ultrasonic-left',
          'sensor-ultrasonic-center',
          'sensor-ultrasonic-right',
          'sensor-ultrasonic-rear',
        ],
      },
    },
    COLOR: {
      candidates: ['sensor-color-center', 'sensor-color-left', 'sensor-color-right'],
      cardinalityMap: {
        '1': ['sensor-color-center'],
        '2': ['sensor-color-left', 'sensor-color-right'],
        '3': ['sensor-color-left', 'sensor-color-center', 'sensor-color-right'],
      },
    },
    INFRARED: {
      candidates: ['sensor-infrared-center', 'sensor-infrared-left', 'sensor-infrared-right'],
      cardinalityMap: {
        '1': ['sensor-infrared-center'],
        '2': ['sensor-infrared-left', 'sensor-infrared-right'],
        '3': ['sensor-infrared-left', 'sensor-infrared-center', 'sensor-infrared-right'],
      },
    },
    TOUCH: {
      candidates: ['sensor-touch-front', 'sensor-touch-rear'],
      cardinalityMap: {
        '1': ['sensor-touch-front'],
        '2': ['sensor-touch-front', 'sensor-touch-rear'],
      },
    },
  },
};

/** LEGO EV3: like the mobile diff-drive contract, but the brick only has a status light. */
export const EV3_SVG_IDS: SvgAnchorContract = {
  ...MOBILE_DIFF_DRIVE_SVG_IDS,
  leds: {
    _L: 'led-status',
  },
};

/** Calli:bot 2: its four RGB LEDs, by the names the Calli:bot preset gives them. */
export const CALLIBOT_SVG_IDS: SvgAnchorContract = {
  ...MOBILE_DIFF_DRIVE_SVG_IDS,
  leds: {
    R_LF: 'led-rgb-0',
    R_RF: 'led-rgb-1',
    R_LR: 'led-rgb-2',
    R_RR: 'led-rgb-3',
  },
};

/** LEGO SPIKE Prime: a 5×5 light matrix, one hub light and no infrared sensor. */
const { INFRARED: _infrared, ...SPIKE_SENSOR_MOUNTS } = MOBILE_DIFF_DRIVE_SVG_IDS.sensorMounts;
export const SPIKE_SVG_IDS: SvgAnchorContract = {
  ...MOBILE_DIFF_DRIVE_SVG_IDS,
  display: 'display-matrix-5x5',
  leds: {
    _R: 'led-status',
  },
  sensorMounts: SPIKE_SENSOR_MOUNTS,
};

/** LEGO BOOST Move hub: its light, and the Color & Distance sensor on the right, or on both sides. */
export const MOVE_SVG_IDS: SvgAnchorContract = {
  chassis: 'robot-chassis',
  wheelLeft: 'wheel-left',
  wheelRight: 'wheel-right',
  leds: {
    _R: 'led-status',
  },
  pins: {},
  sensorMounts: {
    COLOR: {
      candidates: ['sensor-color-right', 'sensor-color-left'],
      cardinalityMap: {
        '1': ['sensor-color-right'],
        '2': ['sensor-color-left', 'sensor-color-right'],
      },
    },
  },
};

/**
 * Makeblock mBot: its two RGB LEDs, ultrasonic sensors, one line follower, whose left and right
 * sensors are the children `<id>-left` and `<id>-right`, and the LED matrix module, which is
 * hidden unless configured.
 */
const { ULTRASONIC: MBOT_ULTRASONIC } = MOBILE_DIFF_DRIVE_SVG_IDS.sensorMounts;
export const MBOT_SVG_IDS: SvgAnchorContract = {
  chassis: 'robot-chassis',
  wheelLeft: 'wheel-left',
  wheelRight: 'wheel-right',
  display: 'display-matrix-16x8',
  leds: {
    RGB_L: 'led-rgb-left',
    RGB_R: 'led-rgb-right',
  },
  pins: {},
  sensorMounts: {
    ...(MBOT_ULTRASONIC && { ULTRASONIC: MBOT_ULTRASONIC }),
    INFRARED: {
      candidates: ['sensor-infrared-center'],
      cardinalityMap: { '1': ['sensor-infrared-center'] },
    },
    LEDMATRIX: {
      candidates: ['display-matrix-16x8'],
      cardinalityMap: { '1': ['display-matrix-16x8'] },
    },
  },
};

export const OMNIDRIVE_SVG_IDS: SvgAnchorContract = {
  ...MOBILE_DIFF_DRIVE_SVG_IDS,
  wheelFrontLeft: 'wheel-front-left',
  wheelFrontRight: 'wheel-front-right',
  wheelRearLeft: 'wheel-rear-left',
  wheelRearRight: 'wheel-rear-right',
};

export const STATIONARY_BOARD_SVG_IDS: SvgAnchorContract = {
  chassis: 'board-chassis',
  display: 'display-matrix-5x5',
  leds: {
    rgb0: 'led-rgb-center',
    rgb1: 'led-rgb-left',
    rgb2: 'led-rgb-right',
  },
  pins: {
    '0': 'pin-0',
    '1': 'pin-1',
    '2': 'pin-2',
    '3': 'pin-3',
    A: 'button-a',
    B: 'button-b',
  },
  sensorMounts: {
    LIGHT: {
      candidates: ['sensor-light-matrix'],
      cardinalityMap: {
        '1': ['sensor-light-matrix'],
      },
    },
    TEMPERATURE: {
      candidates: ['sensor-temp-die'],
      cardinalityMap: {
        '1': ['sensor-temp-die'],
      },
    },
  },
};

/** A configured sensor and the chassis SVG element that shows it. */
export interface SensorElementAssignment {
  port: string;
  componentType: string;
  svgElementId: string;
}

/** Component types shown by the mounts of another type, such as the HiTechnic colour sensor. */
const SHARED_SENSOR_MOUNTS: Partial<Record<ComponentType, ComponentType>> = {
  HT_COLOR: 'COLOR',
};

/** Assigns the sensors configured in `config` to the candidate elements of `contract`. */
export function assignSensorElements(
  config: ConfigurationModel,
  contract: SvgAnchorContract,
): SensorElementAssignment[] {
  const byMount = new Map<string, Array<{ port: string; componentType: ComponentType }>>();
  for (const comp of Object.values(config.components)) {
    const type = comp.componentType;
    if (!isComponentType(type)) continue;
    const mountType = contract.sensorMounts[type] ? type : SHARED_SENSOR_MOUNTS[type];
    if (mountType && contract.sensorMounts[mountType]) {
      const sensor = { port: comp.connections.PORT || comp.name, componentType: type };
      byMount.set(mountType, [...(byMount.get(mountType) ?? []), sensor]);
    }
  }

  const assignments: SensorElementAssignment[] = [];
  for (const [mountType, mountSpec] of Object.entries(contract.sensorMounts)) {
    const sensors = byMount.get(mountType) ?? [];
    const count = sensors.length;
    if (count === 0) continue;
    const maxKey = String(Math.min(count, mountSpec.candidates.length));
    const activeIds =
      mountSpec.cardinalityMap[String(count)] ??
      mountSpec.cardinalityMap[maxKey] ??
      mountSpec.candidates.slice(0, count);
    sensors.forEach(({ port, componentType }, idx) => {
      const svgElementId =
        activeIds[idx] ?? mountSpec.candidates[idx % mountSpec.candidates.length];
      assignments.push({ port, componentType, svgElementId });
    });
  }
  return assignments;
}

/** Sensor candidate elements of `contract` that show none of the sensors configured in `config`. */
export function unusedSensorElementIds(
  config: ConfigurationModel,
  contract: SvgAnchorContract,
): string[] {
  const used = new Set(assignSensorElements(config, contract).map((a) => a.svgElementId));
  return Object.values(contract.sensorMounts)
    .flatMap((mountSpec) => mountSpec.candidates)
    .filter((id) => !used.has(id));
}
