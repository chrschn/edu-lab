/** The layout of the lab: toolbox tier, tabs, drawers, windows and dialogs. */
import { validateConfiguration } from '@edulab/core-ast';
import { t } from '@edulab/i18n';
import type { Tier } from '@edulab/protocol';
import { TierSchema } from '@edulab/protocol';
import { getFeaturesConfig } from '../features_config.js';
import { opensWithoutRobot } from '../share/share_params.js';
import type { LabSlice } from './lab_state.js';
import { CONFIGURATION_ERROR_TOAST } from './toast_slice.js';

/** The tabs of the main area. */
export type TabId = 'program' | 'configuration' | 'nn';

/** The sections of the site, chosen in the top bar; `account` is opened from the avatar. */
export type SectionId = 'lab' | 'tutorials' | 'gallery' | 'account';

/** The sub-pages of the account section. */
export type AccountPanel = 'profile' | 'programs' | 'configurations' | 'groups';

/** The drawers on the right. */
export type DrawerId = 'sim' | 'code' | 'serial' | 'pxt' | 'chat';

/** The windows that float above the simulation. */
export type FloatingWindowId = 'simValuesPanel' | 'simRobotView';

export interface LayoutSlice {
  tier: Tier;
  activeTab: TabId;
  activeDrawer: DrawerId | null;
  /** User-chosen right drawer width; null for the automatic default width. */
  drawerWidthPx: number | null;
  showRobotModal: boolean;
  showLanding: boolean;
  section: SectionId;
  accountPanel: AccountPanel;
  /** The floating windows from bottom to top. */
  floatingWindowOrder: FloatingWindowId[];
  setTier: (tier: Tier) => void;
  /** Switches tabs; an invalid configuration keeps its tab open, with an error toast. */
  setActiveTab: (tab: TabId) => void;
  setActiveDrawer: (drawer: DrawerId | null) => void;
  setDrawerWidthPx: (widthPx: number | null) => void;
  setShowRobotModal: (show: boolean) => void;
  setShowLanding: (show: boolean) => void;
  openLanding: () => void;
  /** Shows a section; leaving the lab stops the simulation. */
  setSection: (section: SectionId) => void;
  /** Shows the account section on `panel`. */
  openAccount: (panel: AccountPanel) => void;
  raiseFloatingWindow: (id: FloatingWindowId) => void;
}

/** The tier the `tier` parameter of a URL query selects, or `beginner`. */
export function tierFromUrlQuery(search: string): Tier {
  const value = new URLSearchParams(search).get('tier')?.trim().toLowerCase();
  const tier = TierSchema.safeParse(value);
  return tier.success ? tier.data : 'beginner';
}

export const createLayoutSlice: LabSlice<LayoutSlice> = (set, get) => ({
  tier: typeof window === 'undefined' ? 'beginner' : tierFromUrlQuery(window.location.search),
  activeTab: 'program',
  activeDrawer: null,
  drawerWidthPx: null,
  showRobotModal: false,
  showLanding:
    typeof window !== 'undefined' &&
    opensWithoutRobot(window.location.search, window.location.hash),
  section: 'lab',
  accountPanel: 'profile',
  floatingWindowOrder: [],

  setTier: (tier) => set({ tier }),
  setActiveTab: (activeTab) => {
    const { activeTab: current, configuration, manifest, locale, showToast } = get();
    if (current === 'configuration' && activeTab !== 'configuration') {
      const errors = validateConfiguration(configuration, manifest);
      if (errors.length > 0) {
        const messages = errors.map((d) => t(d.messageI18nKey, d.messageParams, locale));
        showToast(
          'error',
          t('CONFIGURATION_INVALID_CANNOT_LEAVE', { errors: messages.join(' ') }, locale),
          CONFIGURATION_ERROR_TOAST,
        );
        return;
      }
    }
    set({ activeTab });
  },
  // Leaving the SIM drawer stops the simulated program, unless the serial monitor shows its
  // output; the next start runs it from the beginning.
  setActiveDrawer: (activeDrawer) => {
    if (activeDrawer === 'pxt' && !getFeaturesConfig().extensionsDrawer) return;
    set(
      activeDrawer === 'sim' || activeDrawer === 'serial'
        ? { activeDrawer, ...(activeDrawer === 'serial' && { serialUnread: false }) }
        : { activeDrawer, simRunning: false },
    );
  },
  setDrawerWidthPx: (drawerWidthPx) => set({ drawerWidthPx }),
  setShowRobotModal: (showRobotModal) => set({ showRobotModal }),
  setShowLanding: (showLanding) => set({ showLanding }),
  openLanding: () =>
    set({ showLanding: true, section: 'lab', showRobotModal: false, simRunning: false }),
  setSection: (section) =>
    set(section === 'lab' ? { section } : { section, showRobotModal: false, simRunning: false }),
  openAccount: (accountPanel) => {
    get().setSection('account');
    set({ accountPanel });
  },
  raiseFloatingWindow: (id) =>
    set((state) =>
      state.floatingWindowOrder.at(-1) === id
        ? state
        : { floatingWindowOrder: [...state.floatingWindowOrder.filter((w) => w !== id), id] },
    ),
});
