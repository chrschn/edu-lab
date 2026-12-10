/** The robot, its configuration, the program, and the artifacts derived from them. */
import type { BlocklyWorkspaceState, CodegenOptions } from '@edulab/core-ast';
import {
  canRenameNeuron,
  defaultNeuralNetwork,
  generateStackMachineBytecode,
  generateTargetSourceCode,
  parseBlocklyWorkspaceToAst,
  restoreBlockIds,
  validateProgramAgainstConfiguration,
  withNeuronRenamed,
  withNeuronRenamedInBlocks,
} from '@edulab/core-ast';
import { t } from '@edulab/i18n';
import {
  getDefaultPlatformId,
  getPlatformManifest,
  getPresetConfiguration,
  getRequiredPlatformManifest,
  simBackgroundsFor,
} from '@edulab/platforms';
import type {
  ComponentPropertyKey,
  ConfigComponentInstance,
  ConfigurationModel,
  NeuralNetwork,
  RobotPluginManifest,
  SharedProgram,
  StackMachineProgram,
  ValidationDiagnostic,
} from '@edulab/protocol';
import { programFileName, toRobotId } from '@edulab/protocol';
import type { LabSlice } from './lab_state.js';

/** Where the start block of a new program sits, in workspace coordinates. */
export const DEFAULT_START_POSITION = {
  // Blockly's grid points lie half a spacing (20) off the origin.
  x: 370,
  y: 70,
} as const;

const DEFAULT_START_WORKSPACE: BlocklyWorkspaceState = {
  blocks: {
    languageVersion: 0,
    blocks: [
      {
        type: 'robControls_start',
        id: 'start_root',
        ...DEFAULT_START_POSITION,
      },
    ],
  },
};

/** A configuration saved under a name: in the cloud when logged in, else for this session. */
export interface SavedConfiguration {
  name: string;
  configuration: ConfigurationModel;
  /** The cloud configuration's ID. */
  id?: string;
  /** The group whose teacher offers it. */
  groupName?: string;
}

export interface ProgramSlice {
  robotId: string;
  manifest: RobotPluginManifest;
  programName: string | null;
  workspaceState: BlocklyWorkspaceState;
  /** Counts changes of the workspace from outside Blockly, e.g. a robot change. */
  workspaceRevision: number;
  configuration: ConfigurationModel;
  /** The program's neural network; saved and shared only while the `nn` extension is active. */
  neuralNetwork: NeuralNetwork;
  savedConfigurations: SavedConfiguration[];
  diagnostics: ValidationDiagnostic[];
  generatedSourceCode: string;
  simBytecode: StackMachineProgram;
  nativeCodeOverride: string | null;
  labChanged: boolean;
  markLabChanged: () => void;
  markLabUnchanged: () => void;
  setRobotPlatform: (robotId: string, presetName?: string) => void;
  /** Replaces robot, configuration, extensions, program and simulation start by `shared`. */
  loadSharedProgram: (shared: SharedProgram) => void;
  selectPresetConfiguration: (presetIdOrName: string) => void;
  updateConfiguration: (config: ConfigurationModel) => void;
  setNeuralNetwork: (nn: NeuralNetwork) => void;
  /** Renames a neuron in the network and in the blocks that name it, if the name is free. */
  renameNeuron: (oldName: string, newName: string) => void;
  addConfigComponent: (comp: ConfigComponentInstance) => void;
  removeConfigComponent: (name: string) => void;
  setComponentConnection: (name: string, slotKey: string, connectorId: string) => void;
  setComponentProperty: (name: string, key: ComponentPropertyKey, value: string) => void;
  saveCurrentConfigurationAs: (name: string) => void;
  updateWorkspaceState: (ws: BlocklyWorkspaceState) => void;
  setNativeCodeOverride: (code: string | null) => void;
  /** Renames the program; `name` must be a valid program name. */
  setProgramName: (name: string) => void;
  /** Replaces the program, its configuration and extensions by the robot's defaults. */
  newProgram: () => void;
}

/** Code generation settings, with the lab's program name, which is null while untitled. */
interface ArtifactOptions extends Omit<CodegenOptions, 'programName'> {
  programName: string | null;
  neuralNetwork: NeuralNetwork;
}

/** Compiles the workspace into diagnostics, source code, and simulator bytecode. */
function computeArtifacts(
  ws: BlocklyWorkspaceState,
  config: ConfigurationModel,
  manifest: RobotPluginManifest,
  { programName, neuralNetwork, ...options }: ArtifactOptions,
) {
  const ast = parseBlocklyWorkspaceToAst(ws, manifest.id, neuralNetwork);
  const validation = validateProgramAgainstConfiguration(ast, config, manifest);
  const generatedSourceCode = generateTargetSourceCode(ast, config, manifest, {
    ...options,
    programName: programFileName(programName),
  });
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
    const sys = toRobotId(params.get('loadSystem') ?? '');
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

export const createProgramSlice: LabSlice<ProgramSlice> = (set, get) => {
  const initial = getInitialRobotAndPresetFromUrl();
  return {
    robotId: initial.manifest.id,
    manifest: initial.manifest,
    programName: null,
    workspaceState: DEFAULT_START_WORKSPACE,
    workspaceRevision: 0,
    configuration: initial.configuration,
    neuralNetwork: defaultNeuralNetwork(),
    savedConfigurations: [],
    nativeCodeOverride: null,
    labChanged: false,
    ...computeArtifacts(DEFAULT_START_WORKSPACE, initial.configuration, initial.manifest, {
      programName: null,
      neuralNetwork: defaultNeuralNetwork(),
    }),

    // Switching robots resets all state.
    setRobotPlatform: (robotId, presetName) => {
      const manifest =
        getPlatformManifest(robotId) ?? getRequiredPlatformManifest(getDefaultPlatformId());
      const preset = getPresetConfiguration(manifest.id, presetName);
      const configuration = structuredClone(preset.configuration);
      const workspaceState = structuredClone(DEFAULT_START_WORKSPACE);
      const neuralNetwork = defaultNeuralNetwork();
      const programName = null;
      const artifacts = computeArtifacts(workspaceState, configuration, manifest, {
        programName,
        neuralNetwork,
        locale: get().locale,
      });
      set((state) => ({
        robotId: manifest.id,
        manifest,
        configuration,
        neuralNetwork,
        programName,
        workspaceState,
        workspaceRevision: state.workspaceRevision + 1,
        activeExtensions: [...(manifest.builtinExtensions ?? [])],
        nativeCodeOverride: null,
        labChanged: false,
        // A new or loaded program isn't the open cloud program any more.
        cloudProgram: null,
        saveStatus: 'local',
        activeDrawer: null,
        simRunning: false,
        simBackgroundIndex: 0,
        simStartLayout: null,
        diagnosticsReveal: null,
        ...artifacts,
      }));
      // The chat's snippets and block references belong to the old robot and program.
      get().startNewChat();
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
      const neuralNetwork = shared.neuralNetwork ?? get().neuralNetwork;
      const artifacts = computeArtifacts(workspaceState, configuration, manifest, {
        programName: get().programName,
        neuralNetwork,
        locale: get().locale,
      });
      const { background, robotPose, obstacles } = shared.sim ?? {};
      const backgroundIndex = background
        ? simBackgroundsFor(manifest).findIndex((bg) => bg.id === background)
        : 0;
      // Without its background, the default one is used, and the poses placed on it are dropped.
      const missingBackground = backgroundIndex < 0 ? background : undefined;
      set((state) => ({
        configuration,
        neuralNetwork,
        workspaceState,
        workspaceRevision: state.workspaceRevision + 1,
        activeExtensions: [
          ...new Set([
            ...state.activeExtensions,
            ...(shared.extensions ?? []).filter((ext) =>
              manifest.supportedExtensions.includes(ext),
            ),
          ]),
        ],
        simBackgroundIndex: Math.max(0, backgroundIndex),
        simStartLayout:
          !missingBackground && (robotPose || obstacles) ? { robotPose, obstacles } : null,
        // Not a fresh lab: leaving it would lose the shared program.
        labChanged: true,
        ...artifacts,
      }));
      if (missingBackground) {
        get().showToast(
          'warning',
          t('SHARE_LINK_BACKGROUND_MISSING', { background: missingBackground }, get().locale),
        );
      }
    },

    selectPresetConfiguration: (presetIdOrName) => {
      const { manifest, savedConfigurations, workspaceState, programName, neuralNetwork } = get();
      const userSaved = savedConfigurations.find(
        (c) => c.name.toLowerCase() === presetIdOrName.toLowerCase(),
      );
      const configuration = userSaved
        ? structuredClone(userSaved.configuration)
        : structuredClone(getPresetConfiguration(manifest.id, presetIdOrName).configuration);
      const artifacts = computeArtifacts(workspaceState, configuration, manifest, {
        programName,
        neuralNetwork,
        locale: get().locale,
      });
      set({ configuration, labChanged: true, ...artifacts });
    },

    updateConfiguration: (configuration) => {
      const { workspaceState, manifest, programName, neuralNetwork } = get();
      const artifacts = computeArtifacts(workspaceState, configuration, manifest, {
        programName,
        neuralNetwork,
        locale: get().locale,
      });
      set({ configuration, labChanged: true, ...artifacts });
    },

    setNeuralNetwork: (neuralNetwork) => {
      const { workspaceState, configuration, manifest, programName } = get();
      const artifacts = computeArtifacts(workspaceState, configuration, manifest, {
        programName,
        neuralNetwork,
        locale: get().locale,
      });
      set({ neuralNetwork, labChanged: true, ...artifacts });
    },

    renameNeuron: (oldName, newName) => {
      const { neuralNetwork, workspaceState } = get();
      if (oldName === newName || !canRenameNeuron(neuralNetwork, oldName, newName)) return;
      set((state) => ({
        workspaceState: withNeuronRenamedInBlocks(workspaceState, oldName, newName),
        workspaceRevision: state.workspaceRevision + 1,
      }));
      get().setNeuralNetwork(withNeuronRenamed(neuralNetwork, oldName, newName));
    },

    addConfigComponent: (comp) => {
      const { configuration } = get();
      get().updateConfiguration({
        ...configuration,
        components: { ...configuration.components, [comp.name]: comp },
      });
    },

    removeConfigComponent: (name) => {
      const { configuration } = get();
      const components = { ...configuration.components };
      delete components[name];
      get().updateConfiguration({ ...configuration, components });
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

    setComponentProperty: (name, key, value) => {
      const { configuration } = get();
      const comp = configuration.components[name];
      if (!comp) return;
      get().updateConfiguration({
        ...configuration,
        components: {
          ...configuration.components,
          [name]: { ...comp, properties: { ...comp.properties, [key]: value } },
        },
      });
    },

    saveCurrentConfigurationAs: (name) => {
      const { configuration, savedConfigurations } = get();
      set({
        savedConfigurations: [
          ...savedConfigurations.filter((c) => c.name !== name),
          { name, configuration: structuredClone(configuration) },
        ],
      });
    },

    updateWorkspaceState: (workspaceState) => {
      const { configuration, manifest, programName, neuralNetwork } = get();
      const artifacts = computeArtifacts(workspaceState, configuration, manifest, {
        programName,
        neuralNetwork,
        locale: get().locale,
      });
      set({ workspaceState, ...artifacts });
    },

    setNativeCodeOverride: (nativeCodeOverride) => set({ nativeCodeOverride, labChanged: true }),

    setProgramName: (programName) => {
      const { workspaceState, configuration, manifest, locale, neuralNetwork } = get();
      const artifacts = computeArtifacts(workspaceState, configuration, manifest, {
        programName,
        neuralNetwork,
        locale,
      });
      set({ programName, labChanged: true, ...artifacts });
    },

    // The configuration and extensions belong to the program, so they are reset with it.
    newProgram: () => {
      const { robotId, activeDrawer } = get();
      get().setRobotPlatform(robotId);
      // The open drawer is the user's layout, not part of the program.
      set({ activeDrawer });
    },
    markLabChanged: () => set({ labChanged: true }),
    markLabUnchanged: () => set({ labChanged: false }),
  };
};
