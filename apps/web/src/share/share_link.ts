/** Share links: the program, robot, configuration and simulation start, in the URL fragment. */
import { t } from '@edulab/i18n';
import { getPresetConfiguration, simBackgroundsFor } from '@edulab/platforms';
import type {
  ProgramDraft,
  RobotId,
  SharedProgram,
  SharedSimLayout,
  SharedSimRect,
} from '@edulab/protocol';
import { SharedProgramSchema } from '@edulab/protocol';
import { stripBlockIds } from '@edulab/core-ast';
import { SimulationScene } from '@edulab/simulator';
import { SHARE_HASH_KEY, setRobotParams } from './share_params.js';

import { getSimulationScene } from '../simulation/simulation_engine.js';
import { useLabStore } from '../store/use_lab_store.js';

/** Links longer than this may be cut off by email and chat apps. */
export const LONG_SHARE_LINK_LENGTH = 8192;

/** Reject compressed share payloads above this length before decoding. */
const MAX_SHARE_ENCODED_CHARS = 256 * 1024;

/** Reject decompressed share payloads above 2 MiB (matches `PROGRAM_BODY_LIMIT`). */
const MAX_SHARE_DECOMPRESSED_BYTES = 2 * 1024 * 1024;

/** Rounds `value` to 0.1, which is precise enough for cm in the scene. */
function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * The simulation start of the current scene: its background, and obstacles and, with `withPose`,
 * the robot's pose where they differ from the default.
 */
function currentSimLayout(withPose: boolean): SharedSimLayout | undefined {
  const { manifest, simBackgroundIndex } = useLabStore.getState();
  const backgrounds = simBackgroundsFor(manifest);
  const background = backgrounds[simBackgroundIndex % backgrounds.length];
  const scene = getSimulationScene();
  const defaults = new SimulationScene(background);
  const layout: SharedSimLayout = {};

  // Always by ID, even the default one, so a reordered or removed background is noticed on load.
  if (background) layout.background = background.id;
  const pose = scene.robots[0]?.pose;
  const defaultPose = defaults.defaultRobotPose(manifest);
  if (
    withPose &&
    pose &&
    (round1(pose.x) !== round1(defaultPose.x) ||
      round1(pose.y) !== round1(defaultPose.y) ||
      Math.round(pose.thetaRad * 1000) !== Math.round(defaultPose.thetaRad * 1000))
  ) {
    layout.robotPose = {
      x: round1(pose.x),
      y: round1(pose.y),
      thetaRad: Math.round(pose.thetaRad * 1000) / 1000,
    };
  }
  const rect = (o: SharedSimRect): SharedSimRect => ({
    x: round1(o.x),
    y: round1(o.y),
    width: round1(o.width),
    height: round1(o.height),
  });
  const obstacles = scene.obstacles.map(rect);
  if (JSON.stringify(obstacles) !== JSON.stringify(defaults.obstacles.map(rect))) {
    layout.obstacles = obstacles;
  }
  return Object.keys(layout).length > 0 ? layout : undefined;
}

/** The current program, robot, configuration and simulation start, without block IDs. */
export function currentSharedProgram(): SharedProgram {
  const shared = currentProgram(true);
  return { ...shared, program: stripBlockIds(useLabStore.getState().workspaceState) };
}

/** The current program as the cloud keeps it: with block IDs, and without the robot's pose. */
export function currentProgramDraft(): ProgramDraft {
  return currentProgram(false);
}

/** The current program with block IDs; the robot's pose only `withPose`. */
function currentProgram(withPose: boolean): SharedProgram {
  const { manifest, configuration, activeExtensions, workspaceState, neuralNetwork } =
    useLabStore.getState();
  const preset = getPresetConfiguration(manifest.id, configuration.presetId);
  const shared: SharedProgram = {
    v: 1,
    robot: manifest.id,
    program: { ...workspaceState },
  };
  if (configuration.presetId) shared.preset = configuration.presetId;
  if (JSON.stringify(configuration) !== JSON.stringify(preset.configuration)) {
    shared.configuration = configuration;
  }
  const builtin = manifest.builtinExtensions ?? [];
  const extensions = manifest.supportedExtensions.filter(
    (ext) => activeExtensions.includes(ext) && !builtin.includes(ext),
  );
  if (extensions.length > 0) shared.extensions = extensions;
  if (activeExtensions.includes('nn')) shared.neuralNetwork = neuralNetwork;
  const sim = currentSimLayout(withPose);
  if (sim) shared.sim = sim;
  return shared;
}

/** Returns `shared` compressed and base64url-encoded. */
export async function encodeSharedProgram(shared: SharedProgram): Promise<string> {
  const json = new TextEncoder().encode(JSON.stringify(shared));
  const stream = new Blob([json]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Reads `stream` as UTF-8 up to `maxBytes`; returns null if the stream exceeds the cap. */
async function readCappedUtf8(
  stream: ReadableStream<Uint8Array>,
  maxBytes: number,
): Promise<string | null> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(merged);
}

/** Returns the program encoded in `text`, or null if it is not a valid shared program. */
export async function decodeSharedProgram(text: string): Promise<SharedProgram | null> {
  if (text.length > MAX_SHARE_ENCODED_CHARS) return null;
  try {
    const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    const raw = await readCappedUtf8(stream, MAX_SHARE_DECOMPRESSED_BYTES);
    if (raw === null) return null;
    const json: unknown = JSON.parse(raw);
    const parsed = SharedProgramSchema.safeParse(json);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** A link to the lab that opens the current program. */
export async function createShareLink(): Promise<string> {
  const shared = currentSharedProgram();
  const url = new URL(window.location.href);
  // The program sets the robot and preset itself, but they are also named as for any lab link.
  setRobotParams(url, shared.robot, shared.preset);
  url.hash = `${SHARE_HASH_KEY}=${await encodeSharedProgram(shared)}`;
  return url.toString();
}

/** Loads the program of a share link in the URL, and removes it from the URL. */
export async function loadSharedProgramFromUrl(): Promise<void> {
  const params = new URLSearchParams(window.location.hash.slice(1));
  const encoded = params.get(SHARE_HASH_KEY);
  if (!encoded) return;
  const shared = await decodeSharedProgram(encoded);
  if (shared) {
    useLabStore.getState().loadSharedProgram(shared);
  } else {
    const { locale, showToast } = useLabStore.getState();
    showToast('error', t('SHARE_LINK_INVALID', undefined, locale));
  }
  // Reloading the page sets the robot and preset that were loaded.
  const url = new URL(window.location.href);
  url.hash = '';
  if (shared) {
    const { robotId, configuration } = useLabStore.getState();
    setRobotParams(url, robotId, configuration.presetId);
  }
  window.history.replaceState(window.history.state, '', url);
}

/**
 * Opens the lab's program on the robot `robotId`, with its configuration, extensions, neural
 * network, simulation start and name. Blocks the new robot lacks stay, and validation reports them.
 */
export function convertProgramToRobot(robotId: RobotId): void {
  const { configuration, activeExtensions, programName, activeDrawer } = useLabStore.getState();
  const converted: SharedProgram = {
    ...currentSharedProgram(),
    robot: robotId,
    configuration: { ...configuration, robot: robotId },
    // Built-in extensions of the old robot, which sharing leaves out, become active ones.
    extensions: [...activeExtensions],
  };
  const store = useLabStore.getState();
  store.loadSharedProgram(converted);
  // The open drawer is the user's layout, not part of the program.
  useLabStore.setState({ activeDrawer });
  if (programName !== null) store.setProgramName(programName);
  const url = new URL(window.location.href);
  setRobotParams(url, robotId, configuration.presetId);
  window.history.replaceState(window.history.state, '', url);
  const { manifest, locale, showToast } = useLabStore.getState();
  showToast('success', t('SIMULATION_ONLY_CONVERTED', { robot: manifest.displayName }, locale));
}
