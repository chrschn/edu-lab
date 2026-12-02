import { t } from '@edulab/i18n';
import { getVisiblePlatforms } from '@edulab/platforms';
import type { RobotPluginManifest } from '@edulab/protocol';
import { useState } from 'react';
import type { ReactElement } from 'react';
import { Icon } from '../icons/icon.js';
import { useLabStore } from '../store/use_lab_store.js';
import './robot_selector_modal.css';

/** Modal for picking one of the visible robot platforms. */
export function RobotSelectorModal(): ReactElement | null {
  const locale = useLabStore((s) => s.locale);
  const manifest = useLabStore((s) => s.manifest);
  const showRobotModal = useLabStore((s) => s.showRobotModal);
  const setRobotPlatform = useLabStore((s) => s.setRobotPlatform);
  const setShowRobotModal = useLabStore((s) => s.setShowRobotModal);
  // A robot change resets the program, so it waits for confirmation.
  const [pendingRobot, setPendingRobot] = useState<RobotPluginManifest | null>(null);

  if (!showRobotModal) {
    return null;
  }

  const close = () => {
    setPendingRobot(null);
    setShowRobotModal(false);
  };

  const confirmRobotChange = () => {
    if (pendingRobot) {
      setRobotPlatform(pendingRobot.id);
    }
    close();
  };

  return (
    <div className="edu-modal-backdrop" onClick={close}>
      <div className="edu-modal" onClick={(e) => e.stopPropagation()}>
        <div className="edu-modal-header">
          <span>
            {pendingRobot
              ? t('ROBOT_CHANGE_TITLE', undefined, locale)
              : 'Select Robot System (31 Active Platforms)'}
          </span>
          <button className="edu-icon-btn" onClick={close}>
            ✕
          </button>
        </div>
        {pendingRobot ? (
          <>
            <div className="edu-modal-body">
              <div className="edu-modal-warning">
                <Icon name="statusWarning" />
                <p>{t('ROBOT_CHANGE_WARNING', { robot: pendingRobot.displayName }, locale)}</p>
              </div>
            </div>
            <div className="edu-modal-footer">
              <button className="edu-modal-btn" onClick={() => setPendingRobot(null)}>
                {t('BUTTON_CANCEL', undefined, locale)}
              </button>
              <button className="edu-modal-btn primary" onClick={confirmRobotChange} autoFocus>
                {t('BUTTON_CONTINUE', undefined, locale)}
              </button>
            </div>
          </>
        ) : (
          <div className="edu-modal-body">
            <div className="edu-robot-grid">
              {getVisiblePlatforms().map((p) => (
                <div
                  key={p.id}
                  className={`edu-robot-card ${p.id === manifest.id ? 'selected' : ''}`}
                  onClick={() => {
                    if (p.id === manifest.id) {
                      close();
                    } else {
                      setPendingRobot(p);
                    }
                  }}
                >
                  <div className="edu-robot-card-title">{p.displayName}</div>
                  <div className="edu-robot-card-meta muted">
                    ID: <code>{p.id}</code> · {p.targetLanguage.toUpperCase()} (
                    <code>.{p.binaryExtension}</code>)
                  </div>
                  <div className="edu-robot-card-meta">
                    {p.hasSimulation ? '🟢 2D Sim' : '⚪ Hardware'} · {p.transports[0]?.kind}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
