import { t } from '@edulab/i18n';
import type { MessageKey } from '@edulab/i18n';
import { getVisiblePlatforms } from '@edulab/platforms';
import type { RobotId } from '@edulab/protocol';
import type { ReactElement } from 'react';
import { Icon } from '../icons/icon.js';
import type { IconName } from '../icons/icons.js';
import { setRobotParams } from '../share/share_params.js';
import { useLabStore } from '../store/use_lab_store.js';
import { platformPhotoUrl } from './platform_photos.js';
import './landing_page.css';

/** A feature card of the landing page; none of them is available yet. */
interface LandingAction {
  icon: IconName;
  headline: MessageKey;
  text: MessageKey;
}

const ACTIONS: readonly LandingAction[] = [
  { icon: 'login', headline: 'START_LOGIN_HEADLINE', text: 'START_LOGIN_TEXT' },
  { icon: 'importProgram', headline: 'START_IMPORT_HEADLINE', text: 'START_IMPORT_TEXT' },
  { icon: 'tour', headline: 'START_TOUR_HEADLINE', text: 'START_TOUR_TEXT' },
];

/** Opens the lab with `robotId` and puts it into the URL, so a reload keeps it. */
function startWith(robotId: RobotId): void {
  const { setRobotPlatform, setShowLanding } = useLabStore.getState();
  setRobotPlatform(robotId);
  setShowLanding(false);
  const url = new URL(window.location.href);
  setRobotParams(url, robotId, useLabStore.getState().configuration.presetId);
  window.history.replaceState(window.history.state, '', url);
}

/** Welcome page with the choice of robot platform, shown when the URL names no robot. */
export function LandingPage(): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const start = t('START_START', undefined, locale);

  return (
    <div className="edu-landing">
      <section className="edu-landing-hero">
        <h1 className="edu-landing-headline">
          {t('START_HEADLINE', undefined, locale)
            .split('|')
            .map((word, i) => (
              <span key={i} className="edu-landing-tile">
                {word}
              </span>
            ))}
        </h1>
        <h2 className="edu-landing-title">{t('START_STARTUP_TITLE', undefined, locale)}</h2>
        <p className="edu-landing-teaser">{t('START_TEASER', undefined, locale)}</p>

        <ul className="edu-landing-actions">
          {ACTIONS.map((action) => (
            <li key={action.headline} className="edu-landing-action" aria-disabled="true">
              <span className="edu-landing-action-icon">
                <Icon name={action.icon} />
              </span>
              <div className="edu-landing-action-body">
                <h3>{t(action.headline, undefined, locale)}</h3>
                <p>{t(action.text, undefined, locale)}</p>
                <span className="edu-landing-soon">
                  <Icon name="comingSoon" />
                  {t('START_COMING_SOON', undefined, locale)}
                </span>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section
        className="edu-landing-platforms"
        aria-label={t('START_PLATFORMS_LABEL', undefined, locale)}
      >
        {getVisiblePlatforms().map((p) => {
          const photo = platformPhotoUrl(p.id);
          return (
            <div key={p.id} className="edu-landing-card" onClick={() => startWith(p.id)}>
              {p.announcement !== 'none' && (
                <span className="edu-landing-badge">{p.announcement}</span>
              )}
              {photo ? (
                <img className="edu-landing-photo" src={photo} alt="" />
              ) : (
                <span className="edu-landing-photo">
                  <Icon name="robot" />
                </span>
              )}
              <div className="edu-landing-card-name">{p.displayName}</div>
              <button className="edu-landing-start" aria-label={`${start}: ${p.displayName}`}>
                {start}
                <Icon name="forward" />
              </button>
            </div>
          );
        })}
      </section>
    </div>
  );
}
