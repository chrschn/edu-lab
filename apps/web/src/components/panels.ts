/** The tabs of the main area and the drawers on the right; a new panel is one entry here. */
import type { MessageKey } from '@edulab/i18n';
import { lazy } from 'react';
import type { ComponentType } from 'react';
import { getFeaturesConfig } from '../features_config.js';
import type { IconName } from '../icons/icons.js';
import { registerLocaleLoader } from '../store/locale_slice.js';
import type { DrawerId, LabState, TabId } from '../store/use_lab_store.js';
import { useLabStore } from '../store/use_lab_store.js';

/** Loads Blockly's locale module once and keeps it synchronized with future locale switches. */
export async function ensureBlocklyLocaleLoaded(): Promise<void> {
  const { loadLabLocale } = await import('../blockly/blockly_locale.js');
  registerLocaleLoader(loadLabLocale);
  await loadLabLocale(useLabStore.getState().locale);
}

const BlocklyWorkspacePane = lazy(async () => {
  const [{ BlocklyWorkspacePane: Pane }] = await Promise.all([
    import('../blockly/blockly_workspace_pane.js'),
    ensureBlocklyLocaleLoaded(),
  ]);
  return { default: Pane };
});

const ConfigurationTab = lazy(() =>
  import('../configuration/configuration_tab.js').then((m) => ({ default: m.ConfigurationTab })),
);
const NeuralNetworkTab = lazy(() =>
  import('../extensions/neural_network/nn_tab.js').then((m) => ({ default: m.NeuralNetworkTab })),
);
const SimulationDrawer = lazy(() =>
  import('../simulation/simulation_drawer.js').then((m) => ({ default: m.SimulationDrawer })),
);
const SourceCodeDrawer = lazy(() =>
  import('../code/source_code_drawer.js').then((m) => ({ default: m.SourceCodeDrawer })),
);
const SerialMonitorDrawer = lazy(() =>
  import('../serial/serial_monitor_drawer.js').then((m) => ({ default: m.SerialMonitorDrawer })),
);
const PxtExtensionDrawer = lazy(() =>
  import('../extensions/pxt_extension_drawer.js').then((m) => ({ default: m.PxtExtensionDrawer })),
);
const ChatDrawer = lazy(async () => {
  const [{ ChatDrawer: Drawer }] = await Promise.all([
    import('../chat/chat_drawer.js'),
    ensureBlocklyLocaleLoaded(),
  ]);
  return { default: Drawer };
});

/** A view of the main area, chosen by the tabs below the top bar. */
export interface TabPanel {
  labelKey: MessageKey;
  component: ComponentType;
  /** Whether the tab is offered; without this, always. */
  isAvailable?: (state: LabState) => boolean;
}

/** A drawer that slides in from the right, opened by its tab in the strip. */
export interface DrawerPanel {
  labelKey: MessageKey;
  icon: IconName;
  component: ComponentType;
  /** Whether the drawer is offered; without this, always. */
  isAvailable?: (state: LabState) => boolean;
  /** Whether its tab shows a dot, e.g. for news that arrived while the drawer was closed. */
  hasBadge?: (state: LabState) => boolean;
}

/** The tabs, in their order on the tab bar. */
export const TAB_PANELS: Readonly<Record<TabId, TabPanel>> = {
  program: { labelKey: 'TAB_PROGRAM', component: BlocklyWorkspacePane },
  configuration: { labelKey: 'TAB_CONFIGURATION', component: ConfigurationTab },
  nn: {
    labelKey: 'TAB_NN',
    component: NeuralNetworkTab,
    isAvailable: (state) => state.activeExtensions.includes('nn'),
  },
};

/** The drawers, in their order on the strip. */
export const DRAWER_PANELS: Readonly<Record<DrawerId, DrawerPanel>> = {
  sim: {
    labelKey: 'DRAWER_SIM',
    icon: 'route',
    component: SimulationDrawer,
    isAvailable: (state) => state.manifest.hasSimulation,
  },
  code: { labelKey: 'DRAWER_CODE', icon: 'codeBlocks', component: SourceCodeDrawer },
  serial: {
    labelKey: 'DRAWER_SERIAL',
    icon: 'terminal',
    component: SerialMonitorDrawer,
    hasBadge: (state) => state.serialUnread,
  },
  pxt: {
    labelKey: 'DRAWER_EXTENSIONS',
    icon: 'extension',
    component: PxtExtensionDrawer,
    isAvailable: () => getFeaturesConfig().extensionsDrawer,
  },
  chat: {
    labelKey: 'DRAWER_CHAT',
    icon: 'chat',
    component: ChatDrawer,
    isAvailable: (state) =>
      state.chatAvailable && (!state.chatNeedsLogin || state.sessionUser !== null),
  },
};

/** The entries of a panel record in their order. */
export function panelEntries<K extends string, P>(panels: Readonly<Record<K, P>>): Array<[K, P]> {
  // `Object.entries` loses the key type of the record.
  return Object.entries(panels) as Array<[K, P]>;
}
