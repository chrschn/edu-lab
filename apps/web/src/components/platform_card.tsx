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
  /** Starts a grid row with one card less than the full ones, shifted half a card to center it. */
  shortRowStart?: boolean;
  onSelect: () => void;
}

/** Card with the photo and name of a robot platform, for choosing it. */
export function PlatformCard({
  platform,
  selected,
  shortRowStart,
  onSelect,
}: PlatformCardProps): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const start = t('START_START', undefined, locale);
  const photo = platformPhotoUrl(platform.id);

  return (
    <div
      className={`edu-platform-card ${selected ? 'selected' : ''} ${shortRowStart ? 'short-row-start' : ''}`}
      onClick={onSelect}
    >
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

/** Columns of a platform grid with `count` cards: 3 or 4, so that the rows differ by one card at most. */
export function platformGridColumns(count: number): number {
  const rows = Math.ceil(count / 4);
  return rows === 0 ? 1 : Math.ceil(count / rows);
}

interface PlatformGridProps {
  platforms: readonly RobotPluginManifest[];
  selectedId?: RobotId;
  onSelect: (platform: RobotPluginManifest) => void;
}

/** Platform cards in balanced rows of 3 or 4, e.g. 7 cards as 4 + 3 and 9 as 3 × 3. */
export function PlatformGrid({ platforms, selectedId, onSelect }: PlatformGridProps): ReactElement {
  const columns = platformGridColumns(platforms.length);
  const rows = Math.ceil(platforms.length / columns);
  // The full rows come first, the rows with one card less after them.
  const fullCards = (platforms.length - rows * (columns - 1)) * columns;
  return (
    <div className="edu-platform-grid" style={{ '--edu-platform-columns': columns }}>
      {platforms.map((p, i) => (
        <PlatformCard
          key={p.id}
          platform={p}
          selected={p.id === selectedId}
          shortRowStart={i >= fullCards && (i - fullCards) % (columns - 1) === 0}
          onSelect={() => onSelect(p)}
        />
      ))}
    </div>
  );
}
