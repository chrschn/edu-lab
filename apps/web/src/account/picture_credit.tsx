import { t } from '@edulab/i18n';
import type { ReactElement } from 'react';
import { useLabStore } from '../store/use_lab_store.js';

/** Credit for the OpenMoji pictures of picture passwords, as their license asks. */
export function PictureCredit(): ReactElement {
  const locale = useLabStore((s) => s.locale);
  return (
    <p className="edu-picture-credit">
      {t('PICTURES_CREDIT', undefined, locale)}{' '}
      <a href="https://openmoji.org" target="_blank" rel="noreferrer">
        OpenMoji
      </a>
      ,{' '}
      <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer">
        CC BY-SA 4.0
      </a>
    </p>
  );
}
