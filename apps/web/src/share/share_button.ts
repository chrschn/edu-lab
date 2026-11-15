/** The share button's action: copy a link to the program and tell the user. */
import { t } from '@edulab/i18n';
import { useLabStore } from '../store/use_lab_store.js';
import { createShareLink, LONG_SHARE_LINK_LENGTH } from './share_link.js';

/** Copies a link to the current program to the clipboard and shows a toast. */
export async function shareProgramLink(): Promise<void> {
  const { locale, showToast } = useLabStore.getState();
  try {
    const link = await createShareLink();
    await navigator.clipboard.writeText(link);
    if (link.length > LONG_SHARE_LINK_LENGTH) {
      showToast('warning', t('SHARE_LINK_COPIED_LONG', { length: link.length }, locale));
    } else {
      showToast('success', t('SHARE_LINK_COPIED', undefined, locale));
    }
  } catch (error: unknown) {
    console.error(error);
    showToast('error', t('SHARE_LINK_COPY_FAILED', undefined, locale));
  }
}
