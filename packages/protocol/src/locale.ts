/** The lab's UI languages. */
import { z } from 'zod';

/** The UI locales; `@edulab/i18n` holds their names and dictionaries. */
export const LocaleCodeSchema = z.enum(['en', 'de']);
export type LocaleCode = z.infer<typeof LocaleCodeSchema>;
