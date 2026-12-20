import { PlatformAvailabilityConfigSchema } from '@edulab/protocol';
import type { PlatformAvailabilityConfig } from '@edulab/protocol';
import { fetchRawPlatformConfig } from './platform_config_fetch.js';

/** Loads and validates the deployment's platform configuration. */
export async function loadPlatformConfig(): Promise<PlatformAvailabilityConfig> {
  const raw = await fetchRawPlatformConfig();
  try {
    return PlatformAvailabilityConfigSchema.parse(raw);
  } catch (error: unknown) {
    console.error('Invalid platforms.json; using the build-time configuration.', error);
    return PlatformAvailabilityConfigSchema.parse(EDU_BUILD_PLATFORMS_CONFIG);
  }
}
