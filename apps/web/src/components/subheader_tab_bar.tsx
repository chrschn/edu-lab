import { t } from '@edulab/i18n';
import type { ReactElement } from 'react';
import { useLabStore } from '../store/use_lab_store.js';
import './subheader_tab_bar.css';

/** Tabs below the top bar, switching between the program, configuration, and xNN views. */
export function SubheaderTabBar(): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const activeTab = useLabStore((s) => s.activeTab);
  const activeExtensions = useLabStore((s) => s.activeExtensions);
  const setActiveTab = useLabStore((s) => s.setActiveTab);

  return (
    <div className="edu-tabbar">
      <div className="edu-tabs">
        <button
          className={`edu-tab ${activeTab === 'program' ? 'active' : ''}`}
          onClick={() => setActiveTab('program')}
        >
          {t('TAB_PROGRAM', undefined, locale)}
        </button>
        <button
          className={`edu-tab ${activeTab === 'configuration' ? 'active' : ''}`}
          onClick={() => setActiveTab('configuration')}
        >
          {t('TAB_CONFIGURATION', undefined, locale)}
        </button>
        {activeExtensions.includes('nn') && (
          <button
            className={`edu-tab ${activeTab === 'nn' ? 'active' : ''}`}
            onClick={() => setActiveTab('nn')}
          >
            {t('TAB_NN', undefined, locale)}
          </button>
        )}
      </div>
    </div>
  );
}
