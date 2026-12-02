import { t } from '@edulab/i18n';
import type { ReactElement } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { Icon } from '../icons/icon.js';
import { useLabStore } from '../store/use_lab_store.js';
import { panelEntries, TAB_PANELS } from './panels.js';
import { ProgramChip } from './program_chip.js';
import './subheader_tab_bar.css';

/** Below the top bar: the program's menu, and tabs switching between the views of {@link TAB_PANELS}. */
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
  // The xNN extension can be added and removed unless the robot has it built in.
  const nnOptional = useLabStore(
    (s) =>
      s.manifest.supportedExtensions.includes('nn') &&
      !(s.manifest.builtinExtensions?.includes('nn') ?? false),
  );
  const setActiveTab = useLabStore((s) => s.setActiveTab);

  const addNn = () => {
    useLabStore.getState().toggleExtension('nn');
    setActiveTab('nn');
  };
  const removeNn = () => {
    const { activeTab: shown, toggleExtension } = useLabStore.getState();
    if (shown === 'nn') setActiveTab('program');
    toggleExtension('nn');
  };

  return (
    <div className="edu-tabbar">
      <div className="edu-tabs">
        <ProgramChip />
        {tabs.map((id) => (
          <span key={id} className="edu-tab-slot">
            <button
              className={`edu-tab ${activeTab === id ? 'active' : ''}`}
              onClick={() => setActiveTab(id)}
            >
              {t(TAB_PANELS[id].labelKey, undefined, locale)}
            </button>
            {id === 'nn' && nnOptional && (
              <button
                className="edu-tab-remove"
                title={t('TAB_NN_REMOVE', undefined, locale)}
                aria-label={t('TAB_NN_REMOVE', undefined, locale)}
                onClick={removeNn}
              >
                <Icon name="close" />
              </button>
            )}
          </span>
        ))}
        {nnOptional && !tabs.includes('nn') && (
          <button
            className="edu-tab edu-tab-add"
            title={t('TAB_NN_ADD', undefined, locale)}
            onClick={addNn}
          >
            + xNN
          </button>
        )}
      </div>
    </div>
  );
}
