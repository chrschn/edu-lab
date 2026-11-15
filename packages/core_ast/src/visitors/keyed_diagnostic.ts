import type { MessageKey } from '@edulab/i18n';
import type { ValidationDiagnostic } from '@edulab/protocol';

/** A diagnostic whose message key must exist in the translations. */
export interface KeyedDiagnostic extends ValidationDiagnostic {
  messageI18nKey: MessageKey;
}
