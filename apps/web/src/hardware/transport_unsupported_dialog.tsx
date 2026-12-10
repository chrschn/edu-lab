import type { BrowserApi } from '@edulab/hardware-web';
import { isLinuxDesktop, requiredBrowserApi } from '@edulab/hardware-web';
import { t } from '@edulab/i18n';
import { getPlatformManifest } from '@edulab/platforms';
import type { RobotPluginManifest } from '@edulab/protocol';
import type { ReactElement } from 'react';
import { useEffect, useId } from 'react';
import type { TransportProblem } from '../store/use_lab_store.js';
import { useLabStore } from '../store/use_lab_store.js';
import { hardwareManager } from './direct_link.js';
import { convertProgramToRobot } from '../share/share_link.js';
import { downloadProgram, simulationOnlyTransport } from './hardware_runner.js';
import './transport_unsupported_dialog.css';

/** Names of the browser APIs, which aren't translated. */
const BROWSER_API_NAMES: Record<BrowserApi, string> = {
  webusb: 'WebUSB',
  webhid: 'WebHID',
  webserial: 'Web Serial',
  webbluetooth: 'Web Bluetooth',
  webaudio: 'Web Audio',
};

/**
 * Explains why the program can't be sent to the robot, and offers the download if that helps, or
 * robots to convert the program to if the robot runs only in the simulation.
 */
export function TransportUnsupportedDialog(): ReactElement | null {
  const problem = useLabStore((s) => s.transportProblem);
  return problem && <TransportProblemMessage problem={problem} />;
}

interface TransportProblemProps {
  problem: TransportProblem;
}

function TransportProblemMessage({ problem }: TransportProblemProps): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const manifest = useLabStore((s) => s.manifest);
  const robot = manifest.displayName;
  const setProblem = useLabStore((s) => s.setTransportProblem);
  const titleId = useId();
  const close = () => setProblem(null);
  const targets = problem === 'SIMULATION_ONLY' ? conversionTargets(manifest) : [];
  // The download wouldn't help, as the program still needs the port or can't run on hardware.
  const offersDownload = problem !== 'PORT_OPEN_FAILED' && problem !== 'SIMULATION_ONLY';
  const offersMore = offersDownload || targets.length > 0;
  const titleKey =
    problem === 'NO_BROWSER_API'
      ? 'TRANSPORT_UNSUPPORTED_TITLE'
      : problem === 'SIMULATION_ONLY'
        ? 'SIMULATION_ONLY_TITLE'
        : 'TRANSPORT_PROBLEM_TITLE';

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
          <button
            type="button"
            className={offersMore ? 'edu-modal-btn' : 'edu-modal-btn primary'}
            autoFocus={!offersMore}
            onClick={close}
          >
            {t(offersMore ? 'BUTTON_CANCEL' : 'BUTTON_CLOSE', undefined, locale)}
          </button>
          {targets.map((target, index) => (
            <button
              key={target.id}
              type="button"
              className={index === 0 ? 'edu-modal-btn primary' : 'edu-modal-btn'}
              autoFocus={index === 0}
              onClick={() => {
                close();
                convertProgramToRobot(target.id);
              }}
            >
              {t('SIMULATION_ONLY_CONVERT', { robot: target.displayName }, locale)}
            </button>
          ))}
          {offersDownload && (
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
          )}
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
    case 'SIMULATION_ONLY':
      return (
        <>
          <p>{t('SIMULATION_ONLY_TEXT', undefined, locale)}</p>
          {conversionTargets(manifest).length > 0 && (
            <p>{t('SIMULATION_ONLY_CONVERT_TEXT', undefined, locale)}</p>
          )}
        </>
      );
    case 'PORT_OPEN_FAILED':
      return (
        <>
          <p>
            {t('HARDWARE_ERROR_PORT_OPEN_FAILED', { brick: manifest.displayName }, locale)}{' '}
            {t('TRANSPORT_PORT_IN_USE_HINT', undefined, locale)}
          </p>
          {isLinuxDesktop() && <LinuxAccessHint />}
        </>
      );
  }
}

/** The robots, not disabled, that the program of a simulation-only robot can be converted to. */
function conversionTargets(manifest: RobotPluginManifest): RobotPluginManifest[] {
  const robotIds = simulationOnlyTransport(manifest)?.convertTo ?? [];
  return robotIds.flatMap((id) => getPlatformManifest(id) ?? []);
}

/** Explains that Linux may refuse the access to the port, with a link to instructions. */
function LinuxAccessHint(): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const manifest = useLabStore((s) => s.manifest);
  const url = hardwareManager.pickTransport(manifest.transports)?.linuxAccessUrl;
  return (
    <p>
      {t('TRANSPORT_LINUX_ACCESS_HINT', undefined, locale)}{' '}
      {url && (
        <a href={url} target="_blank" rel="noopener noreferrer">
          {t('TRANSPORT_LINUX_ACCESS_LINK', undefined, locale)}
        </a>
      )}
    </p>
  );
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
