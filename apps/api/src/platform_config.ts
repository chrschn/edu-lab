import * as fs from 'node:fs';
import * as path from 'node:path';
import { PlatformAvailabilityConfigSchema } from '@edulab/protocol';
import type { PlatformAvailabilityConfig } from '@edulab/protocol';

/** The repository's default platform configuration. */
export const DEFAULT_PLATFORMS_CONFIG_PATH = path.resolve(
  import.meta.dirname,
  '../../../config/platforms.json',
);

/** Reads the platform availability configuration. */
export function loadPlatformAvailabilityConfig(
  configPath = process.env.EDU_LAB_PLATFORMS_CONFIG || DEFAULT_PLATFORMS_CONFIG_PATH,
): PlatformAvailabilityConfig {
  const parsed = PlatformAvailabilityConfigSchema.safeParse(
    JSON.parse(fs.readFileSync(configPath, 'utf-8')),
  );
  if (!parsed.success) {
    throw new Error(`Invalid platform configuration in ${configPath}: ${parsed.error.message}`);
  }
  return parsed.data;
}
