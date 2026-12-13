import type { ChassisSvgAsset, RobotPluginManifest } from '@edulab/protocol';
import { CHASSIS_GEOMETRY } from './chassis_geometry.generated.js';
import { MOBILE_DIFF_DRIVE_SVG_IDS } from './svg_ids.js';

/** Where a sensor element sits in a chassis SVG, relative to the pivot. */
export interface SensorPlacement {
  forward: number;
  right: number;
  headingRad?: number;
  outline?: ReadonlyArray<readonly [number, number]>;
  /** The element inside the sensor's that shows its readings, if not the whole sensor. */
  indicatorId?: string;
}

/** Real size, pivot, and outline of a robot's chassis SVG, measured at build time. */
export interface ChassisGeometry {
  /** Size of the `viewBox` across the robot (SVG x axis). */
  widthCm: number;
  /** Size of the `viewBox` from front to back (SVG y axis). */
  lengthCm: number;
  /** Pivot, measured from the front-left (top-left) corner of the `viewBox`. */
  pivotXCm: number;
  pivotYCm: number;
  /** Convex outline with the default sensors, as `[forward, right]` in cm from the pivot. */
  outline: ReadonlyArray<readonly [number, number]>;
  /** Placement of each sensor candidate element in the chassis SVG, keyed by element ID. */
  sensors: Readonly<Record<string, SensorPlacement>>;
  /** Child indices of the display's LEDs by row and column, for a display drawn as LED matrix. */
  matrixCells?: ReadonlyArray<readonly number[]>;
}

/** Chassis SVG for robots without a simulation, which have none of their own. */
export const FALLBACK_CHASSIS: ChassisSvgAsset = {
  file: 'mobile_diff_drive.svg',
  ids: MOBILE_DIFF_DRIVE_SVG_IDS,
};

/** Key of a chassis geometry: the robot ID, or `<robot>/<preset>` for a preset. */
export function chassisGeometryKey(manifest: RobotPluginManifest, presetId?: string): string {
  const preset = manifest.presetConfigurations.find((p) => p.id === presetId);
  return preset?.chassis ? `${manifest.id}/${preset.id}` : manifest.id;
}

/** Chassis SVG and its geometry for `manifest` in the preset `presetId`. */
export function resolveChassis(
  manifest: RobotPluginManifest,
  presetId?: string,
): { asset: ChassisSvgAsset; geometry: ChassisGeometry } {
  const preset = manifest.presetConfigurations.find((p) => p.id === presetId);
  const asset = preset?.chassis ?? manifest.chassis ?? FALLBACK_CHASSIS;
  const key = chassisGeometryKey(manifest, presetId);
  const geometry = CHASSIS_GEOMETRY[key];
  if (!geometry) {
    throw new Error(`No chassis geometry for "${key}"; run \`pnpm run generate:svg\`.`);
  }
  return { asset, geometry };
}
