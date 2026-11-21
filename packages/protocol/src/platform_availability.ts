import { z } from 'zod';
import { ROBOT_IDS } from './robots.js';

/** Listed in the robot selector, only loadable by URL (`hidden`), or unknown (`disabled`). */
export const PlatformVisibilitySchema = z.enum(['visible', 'hidden', 'disabled']);
export type PlatformVisibility = z.infer<typeof PlatformVisibilitySchema>;

/** The per-deployment platform availability, read from `config/platforms.json`. */
export const PlatformAvailabilityConfigSchema = z
  .object({
    /** Applies to every platform not listed in `platforms`. */
    defaultVisibility: PlatformVisibilitySchema,
    platforms: z.partialRecord(z.enum(ROBOT_IDS), PlatformVisibilitySchema).default({}),
  })
  .strict();
export type PlatformAvailabilityConfig = z.infer<typeof PlatformAvailabilityConfigSchema>;
