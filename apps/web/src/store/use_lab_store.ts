/** The lab's store: robot, configuration, program, their derived artifacts, and UI state. */
import type { BlocklyWorkspaceState } from '@edulab/core-ast';
import {
  blocksSimulationRun,
  generateStackMachineBytecode,
  generateTargetSourceCode,
  parseBlocklyWorkspaceToAst,
  validateConfiguration,
  validateProgramAgainstConfiguration,
} from '@edulab/core-ast';
import type { LoadedPxtExtension } from '@edulab/extensions-pxt';
import { loadMakeCodeExtensionFromFiles } from '@edulab/extensions-pxt';
import type { LocaleCode } from '@edulab/i18n';
import { findSupportedLocale, SUPPORTED_LOCALES, t } from '@edulab/i18n';
import {
  getDefaultPlatformId,
  getPlatformManifest,
  getPresetConfiguration,
  getRequiredPlatformManifest,
  simBackgroundsFor,
} from '@edulab/platforms';
import type {
  ConfigComponentInstance,
  ConfigurationModel,
  ExtensionId,
  RobotPluginManifest,
  SharedProgram,
  SharedSimLayout,
  StackMachineProgram,
  ValidationDiagnostic,
} from '@edulab/protocol';
import { create } from 'zustand';
import { loadLabLocale } from '../blockly/blockly_locale.js';
import { registerMakeCodeExtensionBlocksInBlockly } from '../blockly/nepo_blocks.js';
import { restoreBlockIds } from '../share/shared_blocks.js';

const DEFAULT_START_WORKSPACE: BlocklyWorkspaceState = {
  blocks: {
    languageVersion: 0,
    blocks: [
      {
        type: 'robControls_start',
        id: 'start_root',
        x: 360,
        y: 60,
      },
    ],
  },
};

/** Point on the screen in CSS px. */
export interface ScreenPoint {
  x: number;
  y: number;
}

/** How important a toast is, which sets its icon and whether it hides by itself. */
export type ToastKind = 'success' | 'info' | 'warning' | 'error';

/** Where a toast floats: centred, e.g. for configuration errors, or above the run buttons. */
export type ToastPlacement = 'bottom' | 'center';

/** How a toast is shown, besides its kind and message. */
export interface ToastOptions {
  /** Defaults to `bottom`. */
  placement?: ToastPlacement;
  /**
   * Closes the toast once this holds, checked after every change of the lab's state, e.g. once
   * the error it reports is fixed. It must not hold yet when the toast is shown.
   */
  closeWhen?: (state: LabState) => boolean;
}

/** A short message shown on top of the lab. */
export interface StatusToast {
  kind: ToastKind;
  message: string;
  placement: ToastPlacement;
  closeWhen?: (state: LabState) => boolean;
  /** Distinguishes repeated toasts with the same message, so each one is shown anew. */
  id: number;
}

export interface LabState {
  locale: LocaleCode;
  robotId: string;
  manifest: RobotPluginManifest;
  tier: 'beginner' | 'expert';
  activeTab: 'program' | 'configuration' | 'nn';
  activeDrawer: 'sim' | 'code' | 'pxt' | 'doc' | null;
  // User-chosen right drawer width, null = automatic default width.
  drawerWidthPx: number | null;
  activeExtensions: string[];
  loadedPxtExtensions: LoadedPxtExtension[];
  programName: string;
  workspaceState: BlocklyWorkspaceState;
  workspaceRevision: number; // Tracks state changes from outside Blockly (robot change).
  configuration: ConfigurationModel;
  savedCloudConfigurations: Array<{ name: string; configuration: ConfigurationModel }>;
  diagnostics: ValidationDiagnostic[];
  generatedSourceCode: string;
  simBytecode: StackMachineProgram;
  nativeCodeOverride: string | null;
  showRobotModal: boolean;
  simRunning: boolean;
  simBackgroundIndex: number;
  /** Where the robot and obstacles start, from a share link; null for the defaults. */
  simStartLayout: Omit<SharedSimLayout, 'background'> | null;
  simPenDown: boolean;
  simValuesOpen: boolean;
  simValuesPosition: ScreenPoint | null;
  simValuesSectionsOpen: Record<string, boolean>;
  simRobotViewOpen: boolean;
  simRobotViewPosition: ScreenPoint | null;
  floatingWindowOrder: string[];
  statusToast: StatusToast | null;

  /** Loads the language and switches to it. */
  setLocale: (locale: LocaleCode) => Promise<void>;
  setRobotPlatform: (robotId: string, presetName?: string) => void;
  /** Replaces robot, configuration, extensions, program and simulation start by `shared`. */
  loadSharedProgram: (shared: SharedProgram) => void;
  setTier: (tier: 'beginner' | 'expert') => void;
  /** Switches tabs; an invalid configuration keeps its tab open, with an error toast. */
  setActiveTab: (tab: 'program' | 'configuration' | 'nn') => void;
  setActiveDrawer: (drawer: 'sim' | 'code' | 'pxt' | 'doc' | null) => void;
  setDrawerWidthPx: (widthPx: number | null) => void;
  toggleExtension: (extId: ExtensionId) => void;
  loadMakeCodeExtension: (files: Record<string, string>) => LoadedPxtExtension;
  selectPresetConfiguration: (presetIdOrName: string) => void;
  updateConfiguration: (config: ConfigurationModel) => void;
  addConfigComponent: (comp: ConfigComponentInstance) => void;
  removeConfigComponent: (name: string) => void;
  setComponentConnection: (name: string, slotKey: string, connectorId: string) => void;
  saveCurrentConfigurationAs: (name: string) => void;
  updateWorkspaceState: (ws: BlocklyWorkspaceState) => void;
  setNativeCodeOverride: (code: string | null) => void;
  setShowRobotModal: (show: boolean) => void;
  setSimRunning: (running: boolean | ((prev: boolean) => boolean)) => void;
  cycleSimBackground: () => void;
  toggleSimPen: () => void;
  setSimValuesOpen: (open: boolean | ((prev: boolean) => boolean)) => void;
  setSimValuesPosition: (position: ScreenPoint | null) => void;
  setSimValuesSectionOpen: (sectionId: string, open: boolean) => void;
  setSimRobotViewOpen: (open: boolean | ((prev: boolean) => boolean)) => void;
  setSimRobotViewPosition: (position: ScreenPoint | null) => void;
  raiseFloatingWindow: (id: string) => void;
  showToast: (kind: ToastKind, message: string, options?: ToastOptions) => void;
  dismissToast: () => void;
}

/** Compiles the workspace into diagnostics, source code, and simulator bytecode. */
function computeArtifacts(
  ws: BlocklyWorkspaceState,
  config: ConfigurationModel,
  manifest: RobotPluginManifest,
  progName: string,
) {
  const ast = parseBlocklyWorkspaceToAst(ws, manifest.id);
  const validation = validateProgramAgainstConfiguration(ast, config, manifest);
  const generatedSourceCode = generateTargetSourceCode(ast, config, manifest, progName);
  const simBytecode = generateStackMachineBytecode(ast, config);
  return {
    diagnostics: validation.diagnostics,
    generatedSourceCode,
    simBytecode,
  };
}

/** The initial robot and preset, from `?loadSystem=<robotId>&loadConfig=<configName>`. */
function getInitialRobotAndPresetFromUrl(): {
  manifest: RobotPluginManifest;
  configuration: ConfigurationModel;
} {
  let robotId: string = getDefaultPlatformId();
  let loadConfig: string | undefined;

  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    const sys = params.get('loadSystem');
    const cfg = params.get('loadConfig');
    // Unknown and disabled robots fall back to the default one.
    if (sys && getPlatformManifest(sys)) {
      robotId = sys;
    }
    if (cfg) {
      loadConfig = cfg;
    }
  }

  const manifest = getRequiredPlatformManifest(robotId);
  const preset = getPresetConfiguration(robotId, loadConfig);
  return {
    manifest,
    configuration: structuredClone(preset.configuration),
  };
}

/** The initial UI language. */
function getInitialLocale(): LocaleCode {
  // The `lang` URL parameter, then the browser's languages, then English.
  const candidates: string[] = [];
  if (typeof window !== 'undefined') {
    const lang = new URLSearchParams(window.location.search).get('lang');
    if (lang) candidates.push(lang);
  }
  if (typeof navigator !== 'undefined') {
    candidates.push(...(navigator.languages ?? []), navigator.language ?? '');
  }
  for (const tag of candidates) {
    const locale = findSupportedLocale(tag);
    if (locale) return locale;
  }
  return 'en';
}

let lastToastId = 0;

/** Options of configuration error toasts: centred, until the configuration is valid. */
const CONFIGURATION_ERROR_TOAST: ToastOptions = {
  placement: 'center',
  closeWhen: (state) => validateConfiguration(state.configuration, state.manifest).length === 0,
};

/**
 * Why the program cannot run: the configuration's errors if it has any, else the program's.
 * @param blocksRun Whether a diagnostic prevents this kind of run (robot or simulation).
 */
export function runError(
  configuration: ConfigurationModel,
  manifest: RobotPluginManifest,
  locale: string,
  blocksRun: (d: ValidationDiagnostic) => boolean,
): { message: string; options: ToastOptions } {
  const configErrors = validateConfiguration(configuration, manifest);
  if (configErrors.length === 0) {
    return {
      message: t('VALIDATION_BANNER_INVALID_PROGRAM', undefined, locale),
      options: { closeWhen: (state) => !state.diagnostics.some(blocksRun) },
    };
  }
  const errors = configErrors.map((d) => t(d.messageI18nKey, d.messageParams, locale)).join(' ');
  return {
    message: t('CONFIGURATION_INVALID_CANNOT_RUN', { errors }, locale),
    options: CONFIGURATION_ERROR_TOAST,
  };
}

/** A toast with a new ID. */
function newToast(kind: ToastKind, message: string, options: ToastOptions = {}): StatusToast {
  return {
    kind,
    message,
    placement: options.placement ?? 'bottom',
    closeWhen: options.closeWhen,
    id: ++lastToastId,
  };
}

const initial = getInitialRobotAndPresetFromUrl();
const initialLocale = getInitialLocale();
let requestedLocale: LocaleCode = initialLocale;
const initialArtifacts = computeArtifacts(
  DEFAULT_START_WORKSPACE,
  initial.configuration,
  initial.manifest,
  'NEPOprog',
);

export const useLabStore = create<LabState>((set, get) => ({
  locale: initialLocale,
  robotId: initial.manifest.id,
  manifest: initial.manifest,
  tier: 'beginner',
  activeTab: 'program',
  activeDrawer: null,
  drawerWidthPx: null,
  activeExtensions: [...(initial.manifest.builtinExtensions ?? [])],
  loadedPxtExtensions: [],
  programName: 'NEPOprog',
  workspaceState: DEFAULT_START_WORKSPACE,
  workspaceRevision: 0,
  configuration: initial.configuration,
  savedCloudConfigurations: [],
  diagnostics: initialArtifacts.diagnostics,
  generatedSourceCode: initialArtifacts.generatedSourceCode,
  simBytecode: initialArtifacts.simBytecode,
  nativeCodeOverride: null,
  showRobotModal: false,
  simRunning: false,
  simBackgroundIndex: 0,
  simStartLayout: null,
  simPenDown: false,
  simValuesOpen: false,
  simValuesPosition: null,
  simValuesSectionsOpen: {},
  simRobotViewOpen: false,
  simRobotViewPosition: null,
  floatingWindowOrder: [],
  statusToast: null,

  setLocale: async (locale) => {
    // Of overlapping calls, the last one wins.
    requestedLocale = locale;
    try {
      // Switched only once loaded, so that all texts change at once.
      await loadLabLocale(locale);
      if (requestedLocale === locale) set({ locale });
    } catch (error) {
      console.error(error);
      if (requestedLocale !== locale) return;
      // The language stays, and a toast tells why.
      const name = SUPPORTED_LOCALES.find((l) => l.code === locale)?.nativeName ?? locale;
      get().showToast('error', t('LOCALE_LOAD_FAILED', { language: name }, get().locale));
    }
  },

  // Switching robots resets all state.
  setRobotPlatform: (robotId, presetName) => {
    const manifest =
      getPlatformManifest(robotId) ?? getRequiredPlatformManifest(getDefaultPlatformId());
    const preset = getPresetConfiguration(manifest.id, presetName);
    const configuration = structuredClone(preset.configuration);
    const workspaceState = structuredClone(DEFAULT_START_WORKSPACE);
    const programName = 'NEPOprog';
    const artifacts = computeArtifacts(workspaceState, configuration, manifest, programName);
    set((state) => ({
      robotId: manifest.id,
      manifest,
      configuration,
      programName,
      workspaceState,
      workspaceRevision: state.workspaceRevision + 1,
      activeExtensions: [...(manifest.builtinExtensions ?? [])],
      nativeCodeOverride: null,
      activeDrawer: null,
      simRunning: false,
      simBackgroundIndex: 0,
      simStartLayout: null,
      ...artifacts,
    }));
  },

  loadSharedProgram: (shared) => {
    get().setRobotPlatform(shared.robot, shared.preset);
    const { manifest } = get();
    // A configuration of another robot, e.g. from an edited link, is ignored.
    const configuration =
      shared.configuration?.robot === manifest.id
        ? structuredClone(shared.configuration)
        : get().configuration;
    const workspaceState = restoreBlockIds(shared.program);
    const artifacts = computeArtifacts(workspaceState, configuration, manifest, get().programName);
    const { background, robotPose, obstacles } = shared.sim ?? {};
    const backgroundIndex = background
      ? simBackgroundsFor(manifest).findIndex((bg) => bg.id === background)
      : 0;
    // Without its background, the default one is used, and the poses placed on it are dropped.
    const missingBackground = backgroundIndex < 0 ? background : undefined;
    set((state) => ({
      configuration,
      workspaceState,
      workspaceRevision: state.workspaceRevision + 1,
      activeExtensions: [
        ...new Set([
          ...state.activeExtensions,
          ...(shared.extensions ?? []).filter((ext) => manifest.supportedExtensions.includes(ext)),
        ]),
      ],
      simBackgroundIndex: Math.max(0, backgroundIndex),
      simStartLayout:
        !missingBackground && (robotPose || obstacles) ? { robotPose, obstacles } : null,
      ...artifacts,
    }));
    if (missingBackground) {
      get().showToast(
        'warning',
        t('SHARE_LINK_BACKGROUND_MISSING', { background: missingBackground }, get().locale),
      );
    }
  },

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
  // Leaving the SIM drawer stops the simulated program; the next start runs it from the beginning
  setActiveDrawer: (activeDrawer) =>
    set(activeDrawer === 'sim' ? { activeDrawer } : { activeDrawer, simRunning: false }),
  setDrawerWidthPx: (drawerWidthPx) => set({ drawerWidthPx }),

  toggleExtension: (extId) => {
    if (get().manifest.builtinExtensions?.includes(extId)) return;
    const cur = get().activeExtensions;
    const next = cur.includes(extId) ? cur.filter((x) => x !== extId) : [...cur, extId];
    set({ activeExtensions: next });
  },

  loadMakeCodeExtension: (files) => {
    const ext = loadMakeCodeExtensionFromFiles(files);
    registerMakeCodeExtensionBlocksInBlockly(ext);
    set((state) => ({
      loadedPxtExtensions: [...state.loadedPxtExtensions.filter((e) => e.id !== ext.id), ext],
    }));
    return ext;
  },

  selectPresetConfiguration: (presetIdOrName) => {
    const { manifest, savedCloudConfigurations, workspaceState, programName } = get();
    const userSaved = savedCloudConfigurations.find(
      (c) => c.name.toLowerCase() === presetIdOrName.toLowerCase(),
    );
    const configuration = userSaved
      ? structuredClone(userSaved.configuration)
      : structuredClone(getPresetConfiguration(manifest.id, presetIdOrName).configuration);
    const artifacts = computeArtifacts(workspaceState, configuration, manifest, programName);
    set({ configuration, ...artifacts });
  },

  updateConfiguration: (configuration) => {
    const { workspaceState, manifest, programName } = get();
    const artifacts = computeArtifacts(workspaceState, configuration, manifest, programName);
    set({ configuration, ...artifacts });
  },

  addConfigComponent: (comp) => {
    const { configuration } = get();
    const nextConfig: ConfigurationModel = {
      ...configuration,
      components: {
        ...configuration.components,
        [comp.name]: comp,
      },
    };
    get().updateConfiguration(nextConfig);
  },

  removeConfigComponent: (name) => {
    const { configuration } = get();
    const nextComponents = { ...configuration.components };
    delete nextComponents[name];
    get().updateConfiguration({
      ...configuration,
      components: nextComponents,
    });
  },

  setComponentConnection: (name, slotKey, connectorId) => {
    const { configuration } = get();
    const comp = configuration.components[name];
    if (!comp) return;
    get().updateConfiguration({
      ...configuration,
      components: {
        ...configuration.components,
        [name]: { ...comp, connections: { ...comp.connections, [slotKey]: connectorId } },
      },
    });
  },

  saveCurrentConfigurationAs: (name) => {
    const { configuration, savedCloudConfigurations } = get();
    set({
      savedCloudConfigurations: [
        ...savedCloudConfigurations.filter((c) => c.name !== name),
        { name, configuration: structuredClone(configuration) },
      ],
    });
  },

  updateWorkspaceState: (workspaceState) => {
    const { configuration, manifest, programName } = get();
    const artifacts = computeArtifacts(workspaceState, configuration, manifest, programName);
    set({ workspaceState, ...artifacts });
  },

  setNativeCodeOverride: (nativeCodeOverride) => set({ nativeCodeOverride }),
  setShowRobotModal: (showRobotModal) => set({ showRobotModal }),
  setSimRunning: (running) =>
    set((state) => {
      const simRunning = typeof running === 'function' ? running(state.simRunning) : running;
      // Like running on the robot, a program with errors cannot be started.
      if (simRunning && state.diagnostics.some(blocksSimulationRun)) {
        const { message, options } = runError(
          state.configuration,
          state.manifest,
          state.locale,
          blocksSimulationRun,
        );
        return { simRunning: false, statusToast: newToast('error', message, options) };
      }
      return { simRunning };
    }),
  cycleSimBackground: () =>
    set((state) => ({
      simRunning: false,
      simBackgroundIndex: (state.simBackgroundIndex + 1) % simBackgroundsFor(state.manifest).length,
      // The shared start fits only the background it was made for.
      simStartLayout: null,
    })),
  toggleSimPen: () => set((state) => ({ simPenDown: !state.simPenDown })),
  setSimValuesOpen: (open) =>
    set((state) => ({
      simValuesOpen: typeof open === 'function' ? open(state.simValuesOpen) : open,
    })),
  setSimValuesPosition: (simValuesPosition) => set({ simValuesPosition }),
  setSimValuesSectionOpen: (sectionId, open) =>
    set((state) => ({
      simValuesSectionsOpen: { ...state.simValuesSectionsOpen, [sectionId]: open },
    })),
  setSimRobotViewOpen: (open) =>
    set((state) => ({
      simRobotViewOpen: typeof open === 'function' ? open(state.simRobotViewOpen) : open,
    })),
  setSimRobotViewPosition: (simRobotViewPosition) => set({ simRobotViewPosition }),
  raiseFloatingWindow: (id) =>
    set((state) =>
      state.floatingWindowOrder.at(-1) === id
        ? state
        : { floatingWindowOrder: [...state.floatingWindowOrder.filter((w) => w !== id), id] },
    ),

  showToast: (kind, message, options) => set({ statusToast: newToast(kind, message, options) }),
  dismissToast: () => set({ statusToast: null }),
}));

// A toast with a close condition closes as soon as the condition holds.
useLabStore.subscribe((state) => {
  if (state.statusToast?.closeWhen?.(state)) useLabStore.setState({ statusToast: null });
});
