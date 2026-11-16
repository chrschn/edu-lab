import { t } from '@edulab/i18n';
import type { ReactElement } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useLabStore } from '../store/use_lab_store.js';
import { panelEntries, TAB_PANELS } from './panels.js';
import './subheader_tab_bar.css';

/** Tabs below the top bar, switching between the views of {@link TAB_PANELS}. */
export function SubheaderTabBar(): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const activeTab = useLabStore((s) => s.activeTab);
  const tabs = useLabStore(
    useShallow((s) =>
      panelEntries(TAB_PANELS)
        .filter(([, panel]) => panel.isAvailable?.(s) ?? true)
        .map(([id]) => id),
    ),
  );
  const setActiveTab = useLabStore((s) => s.setActiveTab);

  return (
    <div className="edu-tabbar">
      <div className="edu-tabs">
        {tabs.map((id) => (
          <button
            key={id}
            className={`edu-tab ${activeTab === id ? 'active' : ''}`}
            onClick={() => setActiveTab(id)}
          >
            {t(TAB_PANELS[id].labelKey, undefined, locale)}
          </button>
        ))}
      </div>
    </div>
  );
}
