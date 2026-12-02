import { SUPPORTED_LOCALES, t } from '@edulab/i18n';
import { getVisiblePlatforms } from '@edulab/platforms';
import { useState } from 'react';
import type { ReactElement } from 'react';
import eduLabLogoUrl from '../assets/edu_lab_logo.svg';
import eduWordmarkUrl from '../assets/edu_wordmark.svg';
import { robotTransport } from '../hardware/hardware_runner.js';
import { hasRobotLink } from '../hardware/robot_link.js';
import { RobotLinkIndicator } from '../hardware/robot_link_indicator.js';
import { Icon } from '../icons/icon.js';
import { useLabStore } from '../store/use_lab_store.js';
import './top_navbar.css';

/** Shows the landing page, and drops the robot from the URL so a reload shows it too. */
function openLanding(): void {
  useLabStore.getState().openLanding();
  const url = new URL(window.location.href);
  url.searchParams.delete('loadSystem');
  url.searchParams.delete('loadConfig');
  window.history.replaceState(window.history.state, '', url);
}

/** Top bar: logo, menus, extension toggles, the robot, and the language selector. */
export function TopNavbar(): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const manifest = useLabStore((s) => s.manifest);
  const activeExtensions = useLabStore((s) => s.activeExtensions);
  const showRobotModal = useLabStore((s) => s.showRobotModal);
  const showLanding = useLabStore((s) => s.showLanding);
  const setLocale = useLabStore((s) => s.setLocale);
  const setActiveTab = useLabStore((s) => s.setActiveTab);
  const setActiveDrawer = useLabStore((s) => s.setActiveDrawer);
  const toggleExtension = useLabStore((s) => s.toggleExtension);
  const setShowRobotModal = useLabStore((s) => s.setShowRobotModal);
  // A changed lab is reset by the robot chosen on the landing page, so leaving it asks first.
  const [confirmLeave, setConfirmLeave] = useState(false);
  const goHome = () => {
    const { showLanding: onLanding, labChanged } = useLabStore.getState();
    if (onLanding) return;
    if (labChanged) {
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
          <button
            className="edu-brand"
            onClick={goHome}
            title={t('MENU_HOME_TOOLTIP', undefined, locale)}
          >
            <img className="edu-brand-logo" src={eduLabLogoUrl} alt="" />
            <img className="edu-brand-wordmark" src={eduWordmarkUrl} alt="EDU" />
            <span>Lab</span>
          </button>
          {/* The landing page has its own robot choice and no program yet. */}
          {!showLanding && (
            <>
              <button
                className={`edu-nav-btn ${showRobotModal ? '' : 'active'}`}
                onClick={() => setActiveTab('program')}
              >
                <Icon name="edit" />
                {t('MENU_EDIT', undefined, locale)}
              </button>
              <button
                className={`edu-nav-btn ${showRobotModal ? 'active' : ''}`}
                onClick={() => setShowRobotModal(true)}
              >
                <Icon name="robot" />
                {t('MENU_ROBOT', undefined, locale)}
              </button>
              {manifest.supportedExtensions.includes('nn') &&
                !manifest.builtinExtensions?.includes('nn') && (
                  <button
                    className={`edu-nav-btn ${activeExtensions.includes('nn') ? 'nn-active' : ''}`}
                    onClick={() => toggleExtension('nn')}
                  >
                    <Icon name="catNn" />
                    xNN {activeExtensions.includes('nn') ? '✓' : '+'}
                  </button>
                )}
              {manifest.supportedExtensions.includes('pxt') && (
                <button className="edu-nav-btn" onClick={() => setActiveDrawer('pxt')}>
                  <Icon name="extension" />
                  {t('MENU_EXTENSIONS', undefined, locale)}
                </button>
              )}
            </>
          )}
        </div>

        <div className="edu-navbar-right">
          {showLanding ? null : hasRobotLink(robotTransport(manifest)) ? (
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
