import { z } from 'zod';

/** Per-deployment feature flags, read from `config/features.json`. */
export const FeaturesConfigSchema = z
  .object({
    /** Shows the "Extensions" (MakeCode/PXT) drawer on the right. */
    extensionsDrawer: z.boolean().default(true),
  })
  .strict();
export type FeaturesConfig = z.infer<typeof FeaturesConfigSchema>;
