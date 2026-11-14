import { CONFIGURATION_DIAGNOSTIC_CODES } from '@edulab/core-ast';
import { t } from '@edulab/i18n';
import type { ReactElement } from 'react';
import { useLabStore } from '../store/use_lab_store.js';
import './validation_banner.css';

/** Notifications below the tab bar: program errors and the status toast. */
export function ValidationBanner(): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const diagnostics = useLabStore((s) => s.diagnostics);
  // Errors of a block are shown on the block.
  const errors = diagnostics.filter((d) => d.severity === 'error' && !d.blockId);
  const statusToast = useLabStore((s) => s.statusToast);
  const setActiveTab = useLabStore((s) => s.setActiveTab);
  const setStatusToast = useLabStore((s) => s.setStatusToast);

  return (
    <>
      {errors.length > 0 && (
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
      )}

      {statusToast && (
        <div className="edu-status-toast">
          <span>{statusToast}</span>
          <button className="edu-icon-btn" onClick={() => setStatusToast(null)}>
            ✕
          </button>
        </div>
      )}
    </>
  );
}
