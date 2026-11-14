import { isRobotId } from '@edulab/protocol';
import type {
  PlatformAvailabilityConfig,
  PlatformVisibility,
  RobotId,
  RobotPluginManifest,
} from '@edulab/protocol';
import { ALL_ROBOT_PLATFORMS } from './manifests/index.js';

const ALL_VISIBLE: PlatformAvailabilityConfig = { defaultVisibility: 'visible', platforms: {} };

let availability: PlatformAvailabilityConfig = ALL_VISIBLE;

/** Applies the deployment's platform availability. */
export function setPlatformAvailability(config: PlatformAvailabilityConfig): void {
  const loadable = ALL_ROBOT_PLATFORMS.some((p) => visibilityIn(config, p.id) !== 'disabled');
  if (!loadable) {
    throw new Error('The platform configuration disables every robot platform.');
  }
  availability = config;
}

/** Restores the initial state in which every platform is visible. */
export function resetPlatformAvailability(): void {
  availability = ALL_VISIBLE;
}

function visibilityIn(config: PlatformAvailabilityConfig, robotId: string): PlatformVisibility {
  return (isRobotId(robotId) && config.platforms[robotId]) || config.defaultVisibility;
}

export function getPlatformVisibility(robotId: string): PlatformVisibility {
  return visibilityIn(availability, robotId);
}

/** The platforms listed in the robot selector, in display order. */
export function getVisiblePlatforms(): RobotPluginManifest[] {
  return ALL_ROBOT_PLATFORMS.filter((p) => getPlatformVisibility(p.id) === 'visible');
}

/** The platforms that are not disabled, in display order. */
export function getLoadablePlatforms(): RobotPluginManifest[] {
  return ALL_ROBOT_PLATFORMS.filter((p) => getPlatformVisibility(p.id) !== 'disabled');
}

/** The robot to start with: the first visible platform, else the first loadable one. */
export function getDefaultPlatformId(): RobotId {
  const manifest = getVisiblePlatforms()[0] ?? getLoadablePlatforms()[0];
  if (!manifest) {
    throw new Error('No robot platform is loadable.');
  }
  return manifest.id;
}
