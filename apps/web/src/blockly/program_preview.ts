/** Read-only previews of programs that aren't open in the lab, e.g. in the open dialog. */
import { restoreBlockIds } from '@edulab/core-ast';
import type { LocaleCode } from '@edulab/i18n';
import { getPlatformManifest, getPresetConfiguration } from '@edulab/platforms';
import type {
  ConfigurationModel,
  NeuralNetwork,
  ProgramDraft,
  RobotPluginManifest,
} from '@edulab/protocol';
import * as Blockly from 'blockly';
import { useLabStore } from '../store/use_lab_store.js';
import { loadWorkspaceState, lockArduinoLoopBlock } from './blockly_typing.js';
import { setBlocklyLocale } from './blockly_locale.js';
import { registerNepoBlocks } from './nepo_blocks.js';
import { setBlocklyNeuralNetworkSource } from './neuron_fields.js';
import { setBlocklyRobotSource } from './robot_features.js';
import { setBlocklyConfigurationSource } from './sensor_ports.js';
import { TYPE_HINT_RENDERER } from './type_hint_renderer.js';
import { setBlocklyDataTypeSource } from './variable_blocks.js';

/** The largest scale of a preview; larger programs are zoomed out to fit. */
const PREVIEW_SCALE = 0.8;

/** Lets the blocks read the robot, configuration and neural network they depend on. */
function setBlockSources(
  manifest: () => RobotPluginManifest,
  configuration: () => ConfigurationModel,
  neuralNetwork: () => NeuralNetwork | undefined,
): void {
  setBlocklyRobotSource(manifest);
  setBlocklyConfigurationSource(configuration);
  setBlocklyDataTypeSource(() => manifest().dataTypes);
  setBlocklyNeuralNetworkSource(neuralNetwork);
}

/** Lets the blocks read the robot, configuration and neural network of the lab's program. */
export function readBlockSourcesFromLab(): void {
  setBlockSources(
    () => useLabStore.getState().manifest,
    () => useLabStore.getState().configuration,
    () => useLabStore.getState().neuralNetwork,
  );
}

/** Shows `draft` in a read-only workspace in `host`; returns its disposer, or throws if it can't. */
export function showProgramPreview(
  host: HTMLElement,
  draft: ProgramDraft,
  locale: LocaleCode,
): () => void {
  const manifest = getPlatformManifest(draft.robot);
  if (!manifest) throw new Error(`Unknown robot "${draft.robot}"`);
  // A configuration of another robot is ignored, as when the program is opened.
  const configuration =
    draft.configuration?.robot === manifest.id
      ? draft.configuration
      : getPresetConfiguration(manifest.id, draft.preset).configuration;
  // The blocks may not be registered yet, e.g. on the landing page.
  registerNepoBlocks();
  setBlocklyLocale(locale);

  // Injecting makes the new workspace Blockly's main one; the lab's stays main.
  const main = Blockly.getMainWorkspace();
  const ws = Blockly.inject(host, {
    media: `${import.meta.env.BASE_URL}blockly/media/`,
    renderer: TYPE_HINT_RENDERER,
    readOnly: true,
    move: { scrollbars: true, drag: true, wheel: true },
    zoom: { controls: false, wheel: false, startScale: PREVIEW_SCALE },
  });
  Blockly.common.setMainWorkspace(main);
  // The blocks' dropdowns check their values against the program's robot, not the lab's.
  setBlockSources(
    () => manifest,
    () => configuration,
    () => draft.neuralNetwork,
  );
  Blockly.Events.disable();
  try {
    loadWorkspaceState(restoreBlockIds(draft.program), ws);
    lockArduinoLoopBlock(ws, manifest.codegen.runtime);
  } catch (error) {
    ws.dispose();
    throw error;
  } finally {
    Blockly.Events.enable();
    readBlockSourcesFromLab();
  }
  Blockly.svgResize(ws);
  ws.zoomToFit();
  if (ws.getScale() > PREVIEW_SCALE) ws.setScale(PREVIEW_SCALE);
  ws.scrollCenter();
  const resizeObserver = new ResizeObserver(() => Blockly.svgResize(ws));
  resizeObserver.observe(host);
  return () => {
    resizeObserver.disconnect();
    ws.dispose();
  };
}
