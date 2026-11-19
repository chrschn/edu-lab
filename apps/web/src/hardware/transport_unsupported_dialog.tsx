import type { BrowserApi } from '@edulab/hardware-web';
import { requiredBrowserApi } from '@edulab/hardware-web';
import { t } from '@edulab/i18n';
import type { ReactElement } from 'react';
import { useEffect, useId } from 'react';
import { useLabStore } from '../store/use_lab_store.js';
import { hardwareManager } from './direct_link.js';
import { downloadProgram } from './hardware_runner.js';
import './transport_unsupported_dialog.css';

/** Names of the browser APIs, which aren't translated. */
const BROWSER_API_NAMES: Record<BrowserApi, string> = {
  webusb: 'WebUSB',
  webserial: 'Web Serial',
  webbluetooth: 'Web Bluetooth',
  webaudio: 'Web Audio',
};

/** Lists the robot's drivers that this browser can't run and offers to download the program. */
export function TransportUnsupportedDialog(): ReactElement | null {
  const open = useLabStore((s) => s.transportUnsupportedOpen);
  return open ? <UnsupportedMessage /> : null;
}

function UnsupportedMessage(): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const manifest = useLabStore((s) => s.manifest);
  const setOpen = useLabStore((s) => s.setTransportUnsupportedOpen);
  const titleId = useId();
  const close = () => setOpen(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [setOpen]);

  const transports = hardwareManager.unsupportedDriverTransports(manifest.transports);

  return (
    <div className="edu-modal-backdrop" onClick={close}>
      <div
        className="edu-modal edu-transport-unsupported"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="edu-modal-header" id={titleId}>
          {t('TRANSPORT_UNSUPPORTED_TITLE', { robot: manifest.displayName }, locale)}
        </div>
        <div className="edu-modal-body">
          <p>{t('TRANSPORT_UNSUPPORTED_TEXT', undefined, locale)}</p>
          <ul className="edu-transport-unsupported-list">
            {transports.map((transport) => {
              const api = requiredBrowserApi(transport.kind);
              return (
                <li key={transport.kind}>
                  {t(
                    'TRANSPORT_UNSUPPORTED_ITEM',
                    {
                      transport: t(transport.labelI18nKey, undefined, locale),
                      api: api ? BROWSER_API_NAMES[api] : '?',
                    },
                    locale,
                  )}
                </li>
              );
            })}
          </ul>
          <p>{t('TRANSPORT_UNSUPPORTED_HINT', undefined, locale)}</p>
        </div>
        <div className="edu-modal-footer">
          <button type="button" className="edu-modal-btn" onClick={close}>
            {t('BUTTON_CANCEL', undefined, locale)}
          </button>
          <button
            type="button"
            className="edu-modal-btn primary"
            autoFocus
            onClick={() => {
              close();
              downloadProgram();
            }}
          >
            {t('TRANSPORT_UNSUPPORTED_DOWNLOAD', undefined, locale)}
          </button>
        </div>
      </div>
    </div>
  );
}
