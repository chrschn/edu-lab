import { t } from '@edulab/i18n';
import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import type { IconName } from '../icons/icons.js';
import { Icon } from '../icons/icon.js';
import type { ToastKind } from '../store/use_lab_store.js';
import { useLabStore } from '../store/use_lab_store.js';
import './status_toast.css';

/** How long success and info toasts are shown, in ms; warnings and errors stay until closed. */
const AUTO_HIDE_MS = 4000;

const ICONS: Readonly<Record<ToastKind, IconName>> = {
  success: 'statusSuccess',
  info: 'statusInfo',
  warning: 'statusWarning',
  error: 'statusError',
};

/** The current toast, floating above the bottom of the lab. */
export function StatusToast(): ReactElement | null {
  const locale = useLabStore((s) => s.locale);
  const toast = useLabStore((s) => s.statusToast);
  const dismissToast = useLabStore((s) => s.dismissToast);
  // Hovering or focusing the toast keeps it open, so a long message can be read. Stored by
  // toast ID, so that a toast closed while hovered doesn't keep the next one open.
  const [pausedId, setPausedId] = useState<number | null>(null);

  const toastId = toast?.id;
  const paused = toastId !== undefined && pausedId === toastId;
  const autoHide = toast?.kind === 'success' || toast?.kind === 'info';
  useEffect(() => {
    if (toastId === undefined || !autoHide || paused) return;
    // A newer toast clears this timer, as its ID changes.
    const timer = setTimeout(dismissToast, AUTO_HIDE_MS);
    return () => clearTimeout(timer);
  }, [toastId, autoHide, paused, dismissToast]);

  if (!toast) return null;
  return (
    <div
      // A new key per toast replays the entry animation.
      key={toast.id}
      className={`edu-status-toast ${toast.kind}`}
      role={toast.kind === 'error' ? 'alert' : 'status'}
      onMouseEnter={() => setPausedId(toast.id)}
      onMouseLeave={() => setPausedId(null)}
      onFocus={() => setPausedId(toast.id)}
      onBlur={() => setPausedId(null)}
    >
      <Icon name={ICONS[toast.kind]} className="edu-status-toast-icon" />
      <span className="edu-status-toast-message">{toast.message}</span>
      <button
        type="button"
        className="edu-status-toast-close"
        onClick={dismissToast}
        title={t('TOAST_CLOSE', undefined, locale)}
        aria-label={t('TOAST_CLOSE', undefined, locale)}
      >
        <Icon name="close" />
      </button>
    </div>
  );
}
