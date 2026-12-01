import type { PresetConfiguration, RobotPluginManifest } from '@edulab/protocol';
import { getPlatformVisibility } from './availability.js';
import { ALL_ROBOT_PLATFORMS } from './manifests/index.js';

export * from './availability.js';
export * from './avr_targets.js';
export * from './common_blocks.js';
export * from './chassis_geometry.js';
export * from './ev3_pictures.js';
export * from './image_pixels.js';
export * from './predefined_images.js';
export * from './sim_backgrounds.js';
export * from './hardware.js';
export * from './matrix_leds.js';
export * from './svg_ids.js';
export { ALL_ROBOT_PLATFORMS };

const platformMap = new Map<string, RobotPluginManifest>(ALL_ROBOT_PLATFORMS.map((p) => [p.id, p]));

/** The manifest of a loadable platform; disabled platforms are treated as unknown. */
export function getPlatformManifest(robotId: string): RobotPluginManifest | undefined {
  return getPlatformVisibility(robotId) === 'disabled' ? undefined : platformMap.get(robotId);
}

export function getRequiredPlatformManifest(robotId: string): RobotPluginManifest {
  const found = getPlatformManifest(robotId);
  if (!found) {
    throw new Error(`Unknown robot platform "${robotId}".`);
  }
  return found;
}

export function getPresetConfiguration(
  robotId: string,
  presetIdOrName?: string,
): PresetConfiguration {
  const manifest = getRequiredPlatformManifest(robotId);
  if (presetIdOrName) {
    const lower = presetIdOrName.toLowerCase();
    const match = manifest.presetConfigurations.find(
      (p) => p.id.toLowerCase() === lower || p.name.toLowerCase() === lower,
    );
    if (match) {
      return match;
    }
  }
  return manifest.presetConfigurations.find((p) => p.isDefault) ?? manifest.presetConfigurations[0];
}
