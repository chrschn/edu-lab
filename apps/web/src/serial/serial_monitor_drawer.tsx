import { t } from '@edulab/i18n';
import { useLayoutEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { Icon } from '../icons/icon.js';
import type { SerialLine } from '../store/use_lab_store.js';
import { useLabStore } from '../store/use_lab_store.js';
import { robotSendsNoOutput } from './serial_sources.js';
import './serial_monitor_drawer.css';

/** How close to the bottom, in CSS px, the list still counts as scrolled to the end. */
const BOTTOM_SLACK_PX = 8;

/** The text of the lines, for the clipboard. */
function linesAsText(lines: readonly SerialLine[]): string {
  return lines
    .map((line) => (line.kind === 'marker' ? `--- ${line.text} ---` : line.text))
    .join('\n');
}

/** "Serial monitor" drawer: what programs print, in the simulation and on the robot. */
export function SerialMonitorDrawer(): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const lines = useLabStore((s) => s.serialLines);
  const pendingSim = useLabStore((s) => s.serialPending.sim);
  const pendingRobot = useLabStore((s) => s.serialPending.robot);
  const simOnly = useLabStore((s) => robotSendsNoOutput(s.manifest));
  const clearSerial = useLabStore((s) => s.clearSerial);
  const [follow, setFollow] = useState(true);
  const listRef = useRef<HTMLDivElement | null>(null);

  // New lines scroll into view unless the user scrolled up to read older ones.
  useLayoutEffect(() => {
    const list = listRef.current;
    if (follow && list) list.scrollTop = list.scrollHeight;
  }, [follow, lines, pendingSim, pendingRobot]);

  const handleScroll = (): void => {
    const list = listRef.current;
    if (!list) return;
    setFollow(list.scrollHeight - list.scrollTop - list.clientHeight <= BOTTOM_SLACK_PX);
  };

  const copy = (): void => {
    const { showToast } = useLabStore.getState();
    navigator.clipboard
      .writeText(linesAsText(useLabStore.getState().serialLines))
      .then(() => showToast('success', t('SERIAL_COPIED', undefined, locale)))
      .catch(() => undefined);
  };

  const sourceTag = (line: Pick<SerialLine, 'source'>): string =>
    t(line.source === 'sim' ? 'SERIAL_SOURCE_SIM' : 'SERIAL_SOURCE_ROBOT', undefined, locale);
  const pending: Array<Pick<SerialLine, 'source' | 'text'>> = [
    { source: 'sim', text: pendingSim },
    { source: 'robot', text: pendingRobot },
  ];
  const empty = lines.length === 0 && !pendingSim && !pendingRobot;

  return (
    <div className="edu-serial-drawer">
      <div className="edu-serial-toolbar">
        <button
          className="edu-tier-btn icon"
          onClick={clearSerial}
          title={t('SERIAL_CLEAR', undefined, locale)}
          aria-label={t('SERIAL_CLEAR', undefined, locale)}
        >
          <Icon name="trash" />
        </button>
        <button
          className="edu-tier-btn icon"
          onClick={copy}
          disabled={lines.length === 0}
          title={t('SERIAL_COPY', undefined, locale)}
          aria-label={t('SERIAL_COPY', undefined, locale)}
        >
          <Icon name="copy" />
        </button>
        <button
          className={`edu-tier-btn icon ${follow ? 'active' : ''}`}
          onClick={() => setFollow((f) => !f)}
          title={t('SERIAL_AUTOSCROLL', undefined, locale)}
          aria-label={t('SERIAL_AUTOSCROLL', undefined, locale)}
          aria-pressed={follow}
        >
          <Icon name="chevronDown" />
        </button>
      </div>

      {empty ? (
        <div className="edu-serial-empty">
          <p className="edu-help-text">{t('SERIAL_EMPTY', undefined, locale)}</p>
          {simOnly && <p className="edu-meta-text">{t('SERIAL_SIM_ONLY', undefined, locale)}</p>}
        </div>
      ) : (
        <div
          ref={listRef}
          className="edu-serial-list"
          role="log"
          aria-label={t('DRAWER_SERIAL', undefined, locale)}
          onScroll={handleScroll}
        >
          {lines.map((line) =>
            line.kind === 'marker' ? (
              <div key={line.id} className="edu-serial-marker">
                {line.text}
              </div>
            ) : (
              <div key={line.id} className={`edu-serial-line ${line.source}`}>
                <span className="edu-serial-source">{sourceTag(line)}</span>
                <span className="edu-serial-text">{line.text}</span>
              </div>
            ),
          )}
          {pending
            .filter((line) => line.text !== '')
            .map((line) => (
              <div key={`pending-${line.source}`} className={`edu-serial-line ${line.source}`}>
                <span className="edu-serial-source">{sourceTag(line)}</span>
                <span className="edu-serial-text">{line.text}</span>
              </div>
            ))}
        </div>
      )}
    </div>
  );
}
