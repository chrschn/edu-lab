import { t } from '@edulab/i18n';
import type { ReactElement } from 'react';
import { useLabStore } from '../store/use_lab_store.js';
import './site_footer.css';

/** Quiet footer with legal links for full scrollable views (landing, tutorials, gallery, account). */
export function SiteFooter(): ReactElement {
  const locale = useLabStore((s) => s.locale);
  return (
    <footer className="edu-site-footer" aria-label={t('LEGAL_MENU_LABEL', undefined, locale)}>
      <a href="/imprint">{t('IMPRINT_TITLE', undefined, locale)}</a>
      <span aria-hidden="true">·</span>
      <a href="/privacy">{t('PRIVACY_TITLE', undefined, locale)}</a>
      <span aria-hidden="true">·</span>
      <a href="/licenses.txt" target="_blank" rel="noopener">
        {t('LICENSES_TITLE', undefined, locale)}
      </a>
    </footer>
  );
}
