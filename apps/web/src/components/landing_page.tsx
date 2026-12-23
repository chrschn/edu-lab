import { t } from '@edulab/i18n';
import type { MessageKey } from '@edulab/i18n';
import { getVisiblePlatforms } from '@edulab/platforms';
import type { ReactElement } from 'react';
import { Icon } from '../icons/icon.js';
import type { IconName } from '../icons/icons.js';
import { useLabStore } from '../store/use_lab_store.js';
import { openPlatform, PlatformGrid } from './platform_card.js';
import { SiteFooter } from './site_footer.js';
import './landing_page.css';

/** A feature card of the landing page; those without an action are coming soon. */
interface LandingAction {
  icon: IconName;
  headline: MessageKey;
  text: MessageKey;
  action?: () => void;
}

const LOGIN_ACTION: LandingAction = {
  icon: 'login',
  headline: 'START_LOGIN_HEADLINE',
  text: 'START_LOGIN_TEXT',
  action: () => useLabStore.getState().setAccountDialog('login'),
};

const PROGRAMS_ACTION: LandingAction = {
  icon: 'openProgram',
  headline: 'START_PROGRAMS_HEADLINE',
  text: 'START_PROGRAMS_TEXT',
  action: () => useLabStore.getState().setProgramDialog('open'),
};

const OTHER_ACTIONS: readonly LandingAction[] = [
  { icon: 'importProgram', headline: 'START_IMPORT_HEADLINE', text: 'START_IMPORT_TEXT' },
  { icon: 'tour', headline: 'START_TOUR_HEADLINE', text: 'START_TOUR_TEXT' },
];

/** Welcome page with the choice of robot platform, shown when the URL names no robot. */
export function LandingPage(): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const loggedIn = useLabStore((s) => s.sessionUser !== null);
  const actions = [loggedIn ? PROGRAMS_ACTION : LOGIN_ACTION, ...OTHER_ACTIONS];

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
          {actions.map(({ action: onClick, ...action }) => {
            return (
              <li
                key={action.headline}
                className={`edu-landing-action ${onClick ? 'available' : ''}`}
                aria-disabled={!onClick}
              >
                <span className="edu-landing-action-icon">
                  <Icon name={action.icon} />
                </span>
                <div className="edu-landing-action-body">
                  <h3>
                    {onClick ? (
                      <button type="button" onClick={onClick}>
                        {t(action.headline, undefined, locale)}
                      </button>
                    ) : (
                      t(action.headline, undefined, locale)
                    )}
                  </h3>
                  <p>{t(action.text, undefined, locale)}</p>
                  {!onClick && (
                    <span className="edu-landing-soon">
                      <Icon name="comingSoon" />
                      {t('START_COMING_SOON', undefined, locale)}
                    </span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      <section
        className="edu-landing-platforms"
        aria-label={t('START_PLATFORMS_LABEL', undefined, locale)}
      >
        <PlatformGrid platforms={getVisiblePlatforms()} onSelect={(p) => openPlatform(p.id)} />
      </section>
      <SiteFooter />
    </div>
  );
}
