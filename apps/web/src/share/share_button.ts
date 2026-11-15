/** The share button copies a link to the program and tells the user. */
import { t } from '@edulab/i18n';
import { useLabStore } from '../store/use_lab_store.js';
import { createShareLink, LONG_SHARE_LINK_LENGTH } from './share_link.js';

/** How long the toast of a copied link is shown, in ms. */
const COPIED_TOAST_MS = 5000;

/** Copies a link to the current program to the clipboard and shows a toast. */
export async function shareProgramLink(): Promise<void> {
  const { locale, setStatusToast } = useLabStore.getState();
  let toast: string;
  try {
    const link = await createShareLink();
    await navigator.clipboard.writeText(link);
    toast =
      link.length > LONG_SHARE_LINK_LENGTH
        ? t('SHARE_LINK_COPIED_LONG', { length: link.length }, locale)
        : t('SHARE_LINK_COPIED', undefined, locale);
  } catch (error: unknown) {
    console.error(error);
    setStatusToast(t('SHARE_LINK_COPY_FAILED', undefined, locale));
    return;
  }
  setStatusToast(toast);
  // Hidden after a while, unless another toast replaced it.
  setTimeout(() => {
    if (useLabStore.getState().statusToast === toast) setStatusToast(null);
  }, COPIED_TOAST_MS);
}
