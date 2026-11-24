import type { BrowserApi } from '@edulab/hardware-web';
import { requiredBrowserApi } from '@edulab/hardware-web';
import { t } from '@edulab/i18n';
import type { ReactElement } from 'react';
import { useEffect, useId } from 'react';
import type { TransportProblem } from '../store/use_lab_store.js';
import { useLabStore } from '../store/use_lab_store.js';
import { hardwareManager } from './direct_link.js';
import { downloadProgram } from './hardware_runner.js';
import './transport_unsupported_dialog.css';

/** Names of the browser APIs, which aren't translated. */
const BROWSER_API_NAMES: Record<BrowserApi, string> = {
  webusb: 'WebUSB',
  webhid: 'WebHID',
  webserial: 'Web Serial',
  webbluetooth: 'Web Bluetooth',
  webaudio: 'Web Audio',
};

/** Explains why the program can't be sent to the robot, and offers to download it. */
export function TransportUnsupportedDialog(): ReactElement | null {
  const problem = useLabStore((s) => s.transportProblem);
  return problem && <TransportProblemMessage problem={problem} />;
}

interface TransportProblemProps {
  problem: TransportProblem;
}

function TransportProblemMessage({ problem }: TransportProblemProps): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const robot = useLabStore((s) => s.manifest.displayName);
  const setProblem = useLabStore((s) => s.setTransportProblem);
  const titleId = useId();
  const close = () => setProblem(null);
  const titleKey =
    problem === 'NO_BROWSER_API' ? 'TRANSPORT_UNSUPPORTED_TITLE' : 'TRANSPORT_PROBLEM_TITLE';

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setProblem(null);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [setProblem]);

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
          {t(titleKey, { robot }, locale)}
        </div>
        <div className="edu-modal-body">
          <TransportProblemReason problem={problem} />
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

/** The problem in words, and what the user can do about it. */
function TransportProblemReason({ problem }: TransportProblemProps): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const manifest = useLabStore((s) => s.manifest);
  switch (problem) {
    case 'NO_BROWSER_API':
      return (
        <>
          <p>{t('TRANSPORT_UNSUPPORTED_TEXT', undefined, locale)}</p>
          <UnsupportedTransports />
          <p>{t('TRANSPORT_UNSUPPORTED_HINT', undefined, locale)}</p>
        </>
      );
    case 'NO_BOARD_SELECTED':
      return (
        <>
          <p>{t('TRANSPORT_NO_BOARD_TEXT', undefined, locale)}</p>
          {manifest.compilerFamily === 'mbed-calliope' && (
            <p>{t('TRANSPORT_NO_BOARD_CALLIOPE2', undefined, locale)}</p>
          )}
          <p>{t('TRANSPORT_DRIVE_HINT', undefined, locale)}</p>
        </>
      );
    case 'INTERFACE_OUTDATED':
      return (
        <>
          <p>
            {t('HARDWARE_ERROR_INTERFACE_OUTDATED', { brick: manifest.displayName }, locale)}{' '}
            {t('TRANSPORT_OUTDATED_HINT', undefined, locale)}
          </p>
          <p>{t('TRANSPORT_DRIVE_HINT', undefined, locale)}</p>
        </>
      );
  }
}

/** The robot's drivers that this browser can't run, and the APIs they need. */
function UnsupportedTransports(): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const manifest = useLabStore((s) => s.manifest);
  return (
    <ul className="edu-transport-unsupported-list">
      {hardwareManager.unsupportedDriverTransports(manifest.transports).map((transport) => {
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
  );
}
