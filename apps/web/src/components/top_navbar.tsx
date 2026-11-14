import { SUPPORTED_LOCALES, t } from '@edulab/i18n';
import { getVisiblePlatforms } from '@edulab/platforms';
import type { ReactElement } from 'react';
import eduLabLogoUrl from '../assets/edu_lab_logo.svg';
import eduWordmarkUrl from '../assets/edu_wordmark.svg';
import { Icon } from '../icons/icon.js';
import { useLabStore } from '../store/use_lab_store.js';
import './top_navbar.css';

/** Top bar: logo, menus, extension toggles, the robot, and the language selector. */
export function TopNavbar(): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const manifest = useLabStore((s) => s.manifest);
  const activeExtensions = useLabStore((s) => s.activeExtensions);
  const showRobotModal = useLabStore((s) => s.showRobotModal);
  const setLocale = useLabStore((s) => s.setLocale);
  const setActiveTab = useLabStore((s) => s.setActiveTab);
  const setActiveDrawer = useLabStore((s) => s.setActiveDrawer);
  const toggleExtension = useLabStore((s) => s.toggleExtension);
  const setShowRobotModal = useLabStore((s) => s.setShowRobotModal);

  return (
    <header className="edu-navbar">
      <div className="edu-navbar-left">
        <div className="edu-brand">
          <img className="edu-brand-logo" src={eduLabLogoUrl} alt="" />
          <img className="edu-brand-wordmark" src={eduWordmarkUrl} alt="EDU" />
          <span>Lab</span>
        </div>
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
      </div>

      <div className="edu-navbar-right">
        <button
          className="edu-robot-pill"
          onClick={() => setShowRobotModal(true)}
          title={t('MENU_ROBOT_SWITCH_TOOLTIP', { count: getVisiblePlatforms().length }, locale)}
        >
          <span>{manifest.displayName}</span>
          <Icon name="chevronDown" />
        </button>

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
  );
}
