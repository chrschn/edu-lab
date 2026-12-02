import { t } from '@edulab/i18n';
import type { RobotId, RobotPluginManifest } from '@edulab/protocol';
import type { ReactElement } from 'react';
import { Icon } from '../icons/icon.js';
import { setRobotParams } from '../share/share_params.js';
import { useLabStore } from '../store/use_lab_store.js';
import { platformPhotoUrl } from './platform_photos.js';
import './platform_card.css';

/** Opens the lab with `robotId` and puts it into the URL, so a reload keeps it. */
export function openPlatform(robotId: RobotId): void {
  const { setRobotPlatform, setShowLanding } = useLabStore.getState();
  setRobotPlatform(robotId);
  setShowLanding(false);
  const url = new URL(window.location.href);
  setRobotParams(url, robotId, useLabStore.getState().configuration.presetId);
  window.history.replaceState(window.history.state, '', url);
}

interface PlatformCardProps {
  platform: RobotPluginManifest;
  /** Marks the robot the lab currently runs. */
  selected?: boolean;
  onSelect: () => void;
}

/** Card with the photo and name of a robot platform, for choosing it. */
export function PlatformCard({ platform, selected, onSelect }: PlatformCardProps): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const start = t('START_START', undefined, locale);
  const photo = platformPhotoUrl(platform.id);

  return (
    <div className={`edu-platform-card ${selected ? 'selected' : ''}`} onClick={onSelect}>
      {platform.announcement !== 'none' && (
        <span className="edu-platform-badge">{platform.announcement}</span>
      )}
      {photo ? (
        <img className="edu-platform-photo" src={photo} alt="" />
      ) : (
        <span className="edu-platform-photo">
          <Icon name="robot" />
        </span>
      )}
      <div className="edu-platform-card-name">{platform.displayName}</div>
      <button className="edu-platform-start" aria-label={`${start}: ${platform.displayName}`}>
        {start}
        <Icon name="forward" />
      </button>
    </div>
  );
}
