import { t } from '@edulab/i18n';
import { getVisiblePlatforms } from '@edulab/platforms';
import type { RobotPluginManifest } from '@edulab/protocol';
import { useState } from 'react';
import type { ReactElement } from 'react';
import { Icon } from '../icons/icon.js';
import { useLabStore } from '../store/use_lab_store.js';
import { openPlatform, PlatformCard } from './platform_card.js';
import './robot_selector_modal.css';

/** Modal for picking one of the visible robot platforms. */
export function RobotSelectorModal(): ReactElement | null {
  const locale = useLabStore((s) => s.locale);
  const manifest = useLabStore((s) => s.manifest);
  const showRobotModal = useLabStore((s) => s.showRobotModal);
  const setShowRobotModal = useLabStore((s) => s.setShowRobotModal);
  // A robot change resets the lab, so with unsaved changes it waits for confirmation.
  const [pendingRobot, setPendingRobot] = useState<RobotPluginManifest | null>(null);

  if (!showRobotModal) {
    return null;
  }

  const close = () => {
    setPendingRobot(null);
    setShowRobotModal(false);
  };

  const switchTo = (robot: RobotPluginManifest) => {
    openPlatform(robot.id);
    close();
  };

  const choose = (robot: RobotPluginManifest) => {
    if (robot.id === manifest.id) {
      close();
    } else if (useLabStore.getState().labChanged) {
      setPendingRobot(robot);
    } else {
      switchTo(robot);
    }
  };

  if (pendingRobot) {
    return (
      <div className="edu-modal-backdrop" onClick={close}>
        <div className="edu-modal" onClick={(e) => e.stopPropagation()}>
          <div className="edu-modal-header">
            <span>{t('ROBOT_CHANGE_TITLE', undefined, locale)}</span>
          </div>
          <div className="edu-modal-body">
            <div className="edu-modal-warning">
              <Icon name="statusWarning" />
              <p>{t('ROBOT_CHANGE_WARNING', { robot: pendingRobot.displayName }, locale)}</p>
            </div>
          </div>
          <div className="edu-modal-footer">
            <button className="edu-modal-btn" onClick={close}>
              {t('BUTTON_CANCEL', undefined, locale)}
            </button>
            <button
              className="edu-modal-btn primary"
              onClick={() => switchTo(pendingRobot)}
              autoFocus
            >
              {t('BUTTON_CONTINUE', undefined, locale)}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="edu-modal-backdrop" onClick={close}>
      <div className="edu-modal edu-robot-selector" onClick={(e) => e.stopPropagation()}>
        <div className="edu-modal-header">
          <span>{t('ROBOT_SELECT_TITLE', undefined, locale)}</span>
          <button
            className="edu-icon-btn"
            onClick={close}
            aria-label={t('BUTTON_CLOSE', undefined, locale)}
          >
            ✕
          </button>
        </div>
        <div className="edu-modal-body">
          <div className="edu-robot-grid">
            {getVisiblePlatforms().map((p) => (
              <PlatformCard
                key={p.id}
                platform={p}
                selected={p.id === manifest.id}
                onSelect={() => choose(p)}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
