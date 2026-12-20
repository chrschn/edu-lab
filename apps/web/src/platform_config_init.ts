/** Applies the deployment's platform configuration before any store module reads it. */
import { setPlatformAvailability } from '@edulab/platforms';
import { loadPlatformConfig } from './platform_config.js';

setPlatformAvailability(await loadPlatformConfig());
