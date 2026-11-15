import { validateConfiguration } from '@edulab/core-ast';
import { t } from '@edulab/i18n';
import { useEffect, useMemo, useState } from 'react';
import type { HTMLAttributes, ReactElement, ReactNode } from 'react';
import type { IconName } from '../icons/icons.js';
import { Icon } from '../icons/icon.js';
import type { ToastKind, ToastPlacement } from '../store/use_lab_store.js';
import { useLabStore } from '../store/use_lab_store.js';
import './toast_region.css';

/** How long success and info toasts are shown, in ms; warnings and errors stay until closed. */
const AUTO_HIDE_MS = 4000;

const ICONS: Readonly<Record<ToastKind, IconName>> = {
  success: 'statusSuccess',
  info: 'statusInfo',
  warning: 'statusWarning',
  error: 'statusError',
};

interface ToastCardProps extends HTMLAttributes<HTMLDivElement> {
  kind: ToastKind;
  onClose: () => void;
  children: ReactNode;
}

/** A toast: icon by kind, content and a close button. */
function ToastCard({ kind, onClose, children, ...rest }: ToastCardProps): ReactElement {
  const locale = useLabStore((s) => s.locale);
  return (
    <div className={`edu-toast ${kind}`} role={kind === 'error' ? 'alert' : 'status'} {...rest}>
      <Icon name={ICONS[kind]} className="edu-toast-icon" />
      <div className="edu-toast-body">{children}</div>
      <button
        type="button"
        className="edu-toast-close"
        onClick={onClose}
        title={t('TOAST_CLOSE', undefined, locale)}
        aria-label={t('TOAST_CLOSE', undefined, locale)}
      >
        <Icon name="close" />
      </button>
    </div>
  );
}

/** The current status toast if it goes to `placement`; success and info hide by themselves. */
function StatusToast({ placement }: { placement: ToastPlacement }): ReactElement | null {
  const toast = useLabStore((s) => (s.statusToast?.placement === placement ? s.statusToast : null));
  const dismissToast = useLabStore((s) => s.dismissToast);
  // Stored by toast ID, so that a toast closed while hovered doesn't keep the next one open.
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
    <ToastCard
      // A new key per toast replays the entry animation.
      key={toast.id}
      kind={toast.kind}
      onClose={dismissToast}
      onMouseEnter={() => setPausedId(toast.id)}
      onMouseLeave={() => setPausedId(null)}
      onFocus={() => setPausedId(toast.id)}
      onBlur={() => setPausedId(null)}
    >
      {toast.message}
    </ToastCard>
  );
}

/** Errors of the robot configuration, shown outside the configuration tab with a way there. */
function ConfigurationErrorToast(): ReactElement | null {
  const locale = useLabStore((s) => s.locale);
  const activeTab = useLabStore((s) => s.activeTab);
  const configuration = useLabStore((s) => s.configuration);
  const manifest = useLabStore((s) => s.manifest);
  const setActiveTab = useLabStore((s) => s.setActiveTab);
  const errors = useMemo(
    () => validateConfiguration(configuration, manifest),
    [configuration, manifest],
  );
  // Closing hides the toast until the errors change.
  const errorsKey = JSON.stringify(errors);
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);

  // On the configuration tab, leaving it reports the errors instead.
  if (errors.length === 0 || activeTab === 'configuration' || dismissedKey === errorsKey) {
    return null;
  }
  return (
    <ToastCard kind="error" onClose={() => setDismissedKey(errorsKey)}>
      <strong>{t('CONFIGURATION_INVALID', undefined, locale)}</strong>
      <ul className="edu-toast-list">
        {errors.map((d, i) => (
          <li key={i}>{t(d.messageI18nKey, d.messageParams, locale)}</li>
        ))}
      </ul>
      <button
        type="button"
        className="edu-toast-action"
        onClick={() => setActiveTab('configuration')}
      >
        {t('CONFIGURATION_OPEN', undefined, locale)}
      </button>
    </ToastCard>
  );
}

/** Floating toasts: configuration errors in the centre of the lab, others above the bottom. */
export function ToastRegion(): ReactElement {
  return (
    <>
      <div className="edu-toast-region center">
        <ConfigurationErrorToast />
        <StatusToast placement="center" />
      </div>
      <div className="edu-toast-region bottom">
        <StatusToast placement="bottom" />
      </div>
    </>
  );
}
