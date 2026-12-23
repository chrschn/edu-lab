import { SUPPORTED_LOCALES, t } from '@edulab/i18n';
import type { MessageKey } from '@edulab/i18n';
import { getVisiblePlatforms } from '@edulab/platforms';
import { useState } from 'react';
import type { ReactElement } from 'react';
import { AccountMenu } from '../account/account_menu.js';
import eduLabLogoUrl from '../assets/edu_lab_logo.svg';
import eduWordmarkUrl from '../assets/edu_wordmark.svg';
import { robotTransport } from '../hardware/hardware_runner.js';
import { hasRobotLink } from '../hardware/robot_link.js';
import { RobotLinkIndicator } from '../hardware/robot_link_indicator.js';
import { Icon } from '../icons/icon.js';
import type { IconName } from '../icons/icons.js';
import type { SectionId } from '../store/use_lab_store.js';
import { useLabStore } from '../store/use_lab_store.js';
import './top_navbar.css';

/** A section of the site in the top bar. */
interface SectionButton {
  id: SectionId;
  icon: IconName;
  labelKey: MessageKey;
}

const SECTIONS: readonly SectionButton[] = [
  { id: 'lab', icon: 'edit', labelKey: 'MENU_LAB' },
  { id: 'tutorials', icon: 'tutorials', labelKey: 'MENU_TUTORIALS' },
  { id: 'gallery', icon: 'gallery', labelKey: 'MENU_GALLERY' },
];

/** Shows the landing page, and drops the robot from the URL so a reload shows it too. */
function openLanding(): void {
  useLabStore.getState().openLanding();
  const url = new URL(window.location.href);
  url.searchParams.delete('loadSystem');
  url.searchParams.delete('loadConfig');
  window.history.replaceState(window.history.state, '', url);
}

/** Top bar: logo, the sections of the site, the robot, login, and the language selector. */
export function TopNavbar(): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const manifest = useLabStore((s) => s.manifest);
  const showLanding = useLabStore((s) => s.showLanding);
  const section = useLabStore((s) => s.section);
  const chatDebug = useLabStore((s) => s.chatDebug);
  const productionUrl = useLabStore((s) => s.productionUrl);
  const setLocale = useLabStore((s) => s.setLocale);
  const setSection = useLabStore((s) => s.setSection);
  const setShowRobotModal = useLabStore((s) => s.setShowRobotModal);
  // A changed lab is reset by the robot chosen on the landing page, so leaving it asks first.
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [showDevInfo, setShowDevInfo] = useState(false);
  const goHome = () => {
    const { showLanding: onLanding, labChanged } = useLabStore.getState();
    if (labChanged && !onLanding) {
      setConfirmLeave(true);
    } else {
      openLanding();
    }
  };
  const switchTooltip = t(
    'MENU_ROBOT_SWITCH_TOOLTIP',
    { count: getVisiblePlatforms().length },
    locale,
  );

  return (
    <>
      <header className="edu-navbar">
        <div className="edu-navbar-left">
          {/* As wide as the toolbox, whose edge its divider continues. */}
          <div className="edu-brand-column">
            <button
              className="edu-brand"
              onClick={goHome}
              title={t('MENU_HOME_TOOLTIP', undefined, locale)}
            >
              <img className="edu-brand-logo" src={eduLabLogoUrl} alt="" />
              <img className="edu-brand-wordmark" src={eduWordmarkUrl} alt="EDU" />
              <span>Lab</span>
            </button>
          </div>
          <nav className="edu-sections" aria-label={t('MENU_SECTIONS', undefined, locale)}>
            {SECTIONS.map(({ id, icon, labelKey }) => (
              <button
                key={id}
                className={`edu-nav-btn ${section === id ? 'active' : ''}`}
                aria-current={section === id ? 'page' : undefined}
                onClick={() => setSection(id)}
              >
                <Icon name={icon} />
                {t(labelKey, undefined, locale)}
              </button>
            ))}
          </nav>
        </div>

        {chatDebug && (
          <button
            type="button"
            className="edu-dev-badge"
            onClick={() => setShowDevInfo(true)}
            title={t('DEV_INSTANCE_TOOLTIP', undefined, locale)}
          >
            <Icon name="warning" />
            <span>{t('DEV_INSTANCE_BADGE', undefined, locale)}</span>
          </button>
        )}

        <div className="edu-navbar-right">
          {showLanding || section !== 'lab' ? null : hasRobotLink(robotTransport(manifest)) ? (
            <div className="edu-robot-pill linked">
              <RobotLinkIndicator />
              <button
                className="edu-robot-pill-name"
                onClick={() => setShowRobotModal(true)}
                title={switchTooltip}
              >
                <span>{manifest.displayName}</span>
                <Icon name="chevronDown" />
              </button>
            </div>
          ) : (
            <button
              className="edu-robot-pill"
              onClick={() => setShowRobotModal(true)}
              title={switchTooltip}
            >
              <span>{manifest.displayName}</span>
              <Icon name="chevronDown" />
            </button>
          )}

          <AccountMenu />

          <select
            aria-label={t('MENU_LANGUAGE', undefined, locale)}
            value={locale}
            className="edu-locale-select"
            onChange={(e) => {
              const selected = SUPPORTED_LOCALES.find((loc) => loc.code === e.target.value);
              if (selected) void setLocale(selected.code);
            }}
          >
            {SUPPORTED_LOCALES.map((loc) => (
              <option key={loc.code} value={loc.code}>
                {loc.flag} {loc.nativeName}
              </option>
            ))}
          </select>
        </div>
      </header>

      {showDevInfo && (
        <div className="edu-modal-backdrop" onClick={() => setShowDevInfo(false)}>
          <div className="edu-modal" onClick={(e) => e.stopPropagation()}>
            <div className="edu-modal-header">
              <span>{t('DEV_INSTANCE_TITLE', undefined, locale)}</span>
            </div>
            <div className="edu-modal-body">
              <div className="edu-modal-warning">
                <Icon name="statusWarning" />
                <p>{t('DEV_INSTANCE_BODY', undefined, locale)}</p>
              </div>
              <p className="edu-dev-modal-links">
                <a href={productionUrl} target="_blank" rel="noopener">
                  {t('DEV_INSTANCE_PROD_LINK', undefined, locale)}
                </a>
                <a href="/privacy" target="_blank" rel="noopener">
                  {t('DEV_INSTANCE_PRIVACY_LINK', undefined, locale)}
                </a>
              </p>
            </div>
            <div className="edu-modal-footer">
              <button className="edu-modal-btn primary" onClick={() => setShowDevInfo(false)}>
                {t('BUTTON_CLOSE', undefined, locale)}
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmLeave && (
        <div className="edu-modal-backdrop" onClick={() => setConfirmLeave(false)}>
          <div className="edu-modal" onClick={(e) => e.stopPropagation()}>
            <div className="edu-modal-header">
              <span>{t('LANDING_LEAVE_TITLE', undefined, locale)}</span>
            </div>
            <div className="edu-modal-body">
              <div className="edu-modal-warning">
                <Icon name="statusWarning" />
                <p>{t('LANDING_LEAVE_WARNING', undefined, locale)}</p>
              </div>
            </div>
            <div className="edu-modal-footer">
              <button className="edu-modal-btn" onClick={() => setConfirmLeave(false)}>
                {t('BUTTON_CANCEL', undefined, locale)}
              </button>
              <button
                className="edu-modal-btn primary"
                onClick={() => {
                  setConfirmLeave(false);
                  openLanding();
                }}
                autoFocus
              >
                {t('BUTTON_CONTINUE', undefined, locale)}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
