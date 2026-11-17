import { t } from '@edulab/i18n';
import type { FormEvent, ReactElement } from 'react';
import { useEffect, useId, useState } from 'react';
import { useLabStore } from '../store/use_lab_store.js';
import { runProgramOnRobot } from './hardware_runner.js';
import type { ApproveOutcome } from './robot_link.js';
import { approveRobotToken } from './robot_link.js';
import './robot_connect_dialog.css';

/** The length of the codes robot daemons show. */
const CODE_LENGTH = 8;

/** Characters other than the ones daemons use, which leave out `0`, `1`, `I` and `O`. */
const NOT_IN_CODE = /[^2-9A-HJ-NP-Z]/g;

/** Asks for the robot's code when the play button finds no linked robot, then runs the program. */
export function RobotConnectDialog(): ReactElement | null {
  const open = useLabStore((s) => s.connectDialogOpen);
  // Mounted per opening, so each one starts with an empty form.
  return open ? <ConnectForm /> : null;
}

function ConnectForm(): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const robotName = useLabStore((s) => s.manifest.displayName);
  const setConnectDialogOpen = useLabStore((s) => s.setConnectDialogOpen);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const inputId = useId();
  const errorId = useId();

  const close = () => setConnectDialogOpen(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setConnectDialogOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [setConnectDialogOpen]);

  const errorMessage = (outcome: ApproveOutcome): string => {
    switch (outcome.error) {
      case 'NO_ROBOT_WAITING':
        return t('CONNECT_DIALOG_NO_ROBOT_WAITING', undefined, locale);
      case 'WRONG_ROBOT_TYPE':
        return t(
          'CONNECT_DIALOG_WRONG_ROBOT_TYPE',
          { firmware: outcome.firmwareName ?? '?', robot: robotName },
          locale,
        );
      default:
        return t('ROBOT_LINK_SERVER_UNREACHABLE', undefined, locale);
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (connecting) return;
    if (code.length < CODE_LENGTH) {
      setError(t('CONNECT_DIALOG_CODE_TOO_SHORT', undefined, locale));
      return;
    }
    setError(null);
    setConnecting(true);
    const outcome = await approveRobotToken(code);
    setConnecting(false);
    if (outcome.error) {
      setError(errorMessage(outcome));
      return;
    }
    close();
    runProgramOnRobot();
  };

  return (
    <div className="edu-modal-backdrop" onClick={close}>
      <form
        className="edu-modal edu-connect-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${inputId}-title`}
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => void submit(e)}
        noValidate
      >
        <div className="edu-modal-header" id={`${inputId}-title`}>
          {t('CONNECT_DIALOG_TITLE', { robot: robotName }, locale)}
        </div>
        <div className="edu-modal-body">
          <label className="edu-connect-label" htmlFor={inputId}>
            {t('CONNECT_DIALOG_TEXT', undefined, locale)}
          </label>
          <input
            id={inputId}
            className="edu-connect-code"
            value={code}
            maxLength={CODE_LENGTH}
            placeholder={t('CONNECT_DIALOG_CODE_PLACEHOLDER', undefined, locale)}
            aria-invalid={error !== null}
            aria-describedby={error ? errorId : undefined}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            autoFocus
            onChange={(e) => {
              setCode(e.target.value.toUpperCase().replace(NOT_IN_CODE, '').slice(0, CODE_LENGTH));
              setError(null);
            }}
          />
          {error && (
            <p id={errorId} className="edu-connect-error" role="alert">
              {error}
            </p>
          )}
          {connecting && (
            <p className="edu-connect-status" role="status">
              {t('CONNECT_DIALOG_CONNECTING', undefined, locale)}
            </p>
          )}
        </div>
        <div className="edu-modal-footer">
          <button type="button" className="edu-modal-btn" onClick={close}>
            {t('BUTTON_CANCEL', undefined, locale)}
          </button>
          <button type="submit" className="edu-modal-btn primary">
            {t('CONNECT_DIALOG_SUBMIT', undefined, locale)}
          </button>
        </div>
      </form>
    </div>
  );
}
