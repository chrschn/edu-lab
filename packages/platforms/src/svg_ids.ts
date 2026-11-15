import type { ConfigurationModel, SvgAnchorContract } from '@edulab/protocol';

/**
 * Element ID contracts of the chassis SVGs, whose IDs must all exist in the SVG. Every chassis SVG
 * (checked by `pnpm run validate:svg`):
 * - states the robot's real size as root `width`/`height` in cm, with the `viewBox` aspect ratio;
 * - faces up (−y), turning around the midpoint of its wheels, or the `viewBox` center without;
 * - turns each ultrasonic candidate by a `rotate()`/`matrix()` to the direction it faces.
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

/** Assigns the sensors configured in `config` to the candidate elements of `contract`. */
export function assignSensorElements(
  config: ConfigurationModel,
  contract: SvgAnchorContract,
): SensorElementAssignment[] {
  const byType = new Map<string, string[]>();
  for (const comp of Object.values(config.components)) {
    const ct = comp.componentType.toUpperCase();
    const type = ct === 'COLOUR' ? 'COLOR' : ct === 'LINE' ? 'INFRARED' : ct;
    if (contract.sensorMounts[type]) {
      byType.set(type, [...(byType.get(type) ?? []), comp.connections.PORT || comp.name]);
    }
  }

  const assignments: SensorElementAssignment[] = [];
  for (const [componentType, mountSpec] of Object.entries(contract.sensorMounts)) {
    const ports = byType.get(componentType) ?? [];
    const count = ports.length;
    if (count === 0) continue;
    const maxKey = String(Math.min(count, mountSpec.candidates.length));
    const activeIds =
      mountSpec.cardinalityMap[String(count)] ??
      mountSpec.cardinalityMap[maxKey] ??
      mountSpec.candidates.slice(0, count);
    ports.forEach((port, idx) => {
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
