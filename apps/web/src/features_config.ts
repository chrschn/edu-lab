import { FeaturesConfigSchema } from '@edulab/protocol';
import type { FeaturesConfig } from '@edulab/protocol';

const DEFAULT_FEATURES_CONFIG: FeaturesConfig = { extensionsDrawer: true };

let activeFeaturesConfig: FeaturesConfig = DEFAULT_FEATURES_CONFIG;

/** Returns the active per-deployment feature flags. */
export function getFeaturesConfig(): FeaturesConfig {
  return activeFeaturesConfig;
}

/** Replaces the active per-deployment feature flags. */
export function setFeaturesConfig(config: FeaturesConfig): void {
  activeFeaturesConfig = config;
}

/** Loads and validates the deployment's feature flags from `/features.json`. */
export async function loadFeaturesConfig(): Promise<FeaturesConfig> {
  try {
    const response = await fetch(`${import.meta.env.BASE_URL}features.json`, {
      cache: 'no-cache',
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const raw = (await response.json()) as unknown;
    return FeaturesConfigSchema.parse(raw);
  } catch (error: unknown) {
    console.error('Could not load features.json; using the build-time configuration.', error);
    const fallback = FeaturesConfigSchema.safeParse(EDU_BUILD_FEATURES_CONFIG);
    return fallback.success ? fallback.data : DEFAULT_FEATURES_CONFIG;
  }
}
