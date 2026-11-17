import { t } from '@edulab/i18n';
import type { MessageKey } from '@edulab/i18n';
import type { ReactElement } from 'react';
import { useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { RobotLinkDisplayState } from '../store/use_lab_store.js';
import { useLabStore } from '../store/use_lab_store.js';
import { disconnectRobot } from './robot_link.js';
import './robot_link_indicator.css';

const STATE_KEYS: Record<RobotLinkDisplayState, MessageKey> = {
  none: 'ROBOT_LINK_STATE_NONE',
  waiting: 'ROBOT_LINK_STATE_WAITING',
  connected: 'ROBOT_LINK_STATE_CONNECTED',
  busy: 'ROBOT_LINK_STATE_BUSY',
  disconnected: 'ROBOT_LINK_STATE_DISCONNECTED',
};

/** The status dot of the robot link, which opens a popover with the robot's details. */
export function RobotLinkIndicator(): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const { state, token, brickName, battery } = useLabStore(useShallow((s) => s.robotLink));
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (e.target instanceof Node && !rootRef.current?.contains(e.target)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const stateText = t(STATE_KEYS[state], undefined, locale);
  const label = t('ROBOT_LINK_INDICATOR', { state: stateText }, locale);

  return (
    <span ref={rootRef} className="edu-robot-link">
      <button
        type="button"
        className="edu-robot-link-btn"
        title={brickName ? `${label} (${brickName})` : label}
        aria-label={label}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <span className={`edu-robot-link-dot ${state}`} />
      </button>
      {open && (
        <div className="edu-robot-link-popover" role="dialog" aria-label={label}>
          <div className="edu-robot-link-state">
            <span className={`edu-robot-link-dot ${state}`} />
            {stateText}
          </div>
          {token ? (
            <>
              {brickName && (
                <div className="edu-robot-link-row">
                  <span>{t('ROBOT_LINK_NAME', undefined, locale)}</span>
                  <span>{brickName}</span>
                </div>
              )}
              {battery && (
                <div className="edu-robot-link-row">
                  <span>{t('ROBOT_LINK_BATTERY', undefined, locale)}</span>
                  <span>{t('ROBOT_LINK_BATTERY_VALUE', { volts: battery }, locale)}</span>
                </div>
              )}
              <button
                type="button"
                className="edu-modal-btn edu-robot-link-disconnect"
                onClick={() => {
                  setOpen(false);
                  void disconnectRobot();
                }}
              >
                {t('ROBOT_LINK_DISCONNECT', undefined, locale)}
              </button>
            </>
          ) : (
            <p className="edu-robot-link-hint">{t('ROBOT_LINK_HINT_CONNECT', undefined, locale)}</p>
          )}
        </div>
      )}
    </span>
  );
}
