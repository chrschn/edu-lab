import { CONFIGURATION_DIAGNOSTIC_CODES } from '@edulab/core-ast';
import { t } from '@edulab/i18n';
import type { ReactElement } from 'react';
import { useLabStore } from '../store/use_lab_store.js';
import './validation_banner.css';

/** Program errors that are not shown on a block, below the tab bar. */
export function ValidationBanner(): ReactElement | null {
  const locale = useLabStore((s) => s.locale);
  const diagnostics = useLabStore((s) => s.diagnostics);
  // Errors of a block are shown on the block.
  const errors = diagnostics.filter((d) => d.severity === 'error' && !d.blockId);
  const setActiveTab = useLabStore((s) => s.setActiveTab);

  if (errors.length === 0) return null;
  return (
    <div className="edu-validation-banner" role="alert">
      <div>
        <strong>⚠️ {t('VALIDATION_BANNER_INVALID_PROGRAM', undefined, locale)}</strong>
        <ul className="edu-validation-list">
          {errors.map((d, i) => (
            <li key={i}>{t(d.messageI18nKey, d.messageParams, locale)}</li>
          ))}
        </ul>
      </div>
      {errors.some((d) => CONFIGURATION_DIAGNOSTIC_CODES.has(d.code)) && (
        <button className="edu-tier-btn active" onClick={() => setActiveTab('configuration')}>
          {t('TAB_CONFIGURATION', undefined, locale)} →
        </button>
      )}
    </div>
  );
}
