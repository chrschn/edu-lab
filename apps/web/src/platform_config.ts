import { PlatformAvailabilityConfigSchema } from '@edulab/protocol';
import type { PlatformAvailabilityConfig } from '@edulab/protocol';

/** Loads the deployment's platform configuration. */
export async function loadPlatformConfig(): Promise<PlatformAvailabilityConfig> {
  try {
    // Served next to `index.html`; not cached, so a replaced file applies on the next load.
    const response = await fetch(`${import.meta.env.BASE_URL}platforms.json`, {
      cache: 'no-cache',
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    return PlatformAvailabilityConfigSchema.parse(await response.json());
  } catch (error: unknown) {
    // Falls back to the configuration the app was built with.
    console.error('Could not load platforms.json; using the build-time configuration.', error);
    return PlatformAvailabilityConfigSchema.parse(EDU_BUILD_PLATFORMS_CONFIG);
  }
}
