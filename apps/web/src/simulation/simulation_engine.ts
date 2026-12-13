/** Simulation engine: owns the {@link SimulationScene} and advances it in time. */
import { speechVoiceOfLocale } from '@edulab/core-ast';
import { t } from '@edulab/i18n';
import { simBackgroundsFor } from '@edulab/platforms';
import { C } from '@edulab/protocol';
import type { SharedSimRect } from '@edulab/protocol';
import type { SimObstacle, SimSound, SimSpeech, StackMachineInterpreter } from '@edulab/simulator';
import {
  copyBoardInputs,
  DEFAULT_OBSTACLE_COLOR,
  SimulationScene,
  speechDurationMs,
} from '@edulab/simulator';
import { useEffect } from 'react';
import { create } from 'zustand';
import { useLabStore } from '../store/use_lab_store.js';
import { attachBackgroundSampler } from './background_images.js';
import { SoundPlayer } from './sound_player.js';
import { SpeechPlayer } from './speech_player.js';

/** UI-facing snapshot of the simulated robot. */
export interface SimTelemetry {
  /** Background of the scene, e.g. `simple`. */
  backgroundId: string;
  /** Text currently shown on the robot's display (empty string if none). */
  displayText: string;
}

/** The latest {@link SimTelemetry}, since React can't observe the mutable scene. */
export const useSimTelemetry = create<SimTelemetry>(() => ({
  backgroundId: '',
  displayText: '',
}));

let currentScene = new SimulationScene();

const soundPlayer = new SoundPlayer();
const speechPlayer = new SpeechPlayer();

/** Instructions that play a sound. */
const SOUND_OPCODES: readonly string[] = [C.TONE_ACTION, C.PLAY_FILE_ACTION];

/** The current scene, replaced whenever it is rebuilt or reset. */
export function getSimulationScene(): SimulationScene {
  return currentScene;
}

/** Copies the values the UI shows of the current scene into {@link useSimTelemetry}. */
export function publishSimulationTelemetry(): void {
  const robot = currentScene.robots[0];
  const next: SimTelemetry = {
    backgroundId: currentScene.background?.id ?? '',
    displayText: robot?.interpreter.hardwareState.actions.displayText ?? '',
  };
  const prev = useSimTelemetry.getState();
  // Only on changes, as this runs every frame.
  if (prev.backgroundId !== next.backgroundId || prev.displayText !== next.displayText) {
    useSimTelemetry.setState(next);
  }
}

/** Moves the lines the simulated program printed into the serial monitor. */
export function publishSerialOutput(): void {
  const output = currentScene.robots[0]?.interpreter.hardwareState.actions.serialOutput;
  if (!output?.length) return;
  const text = output
    .splice(0)
    .map((line) => `${line}\n`)
    .join('');
  useLabStore.getState().appendSerialText('sim', text);
}

/** Whether the point is inside `scene`. */
function insideScene(scene: SimulationScene, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x <= scene.width && y <= scene.height;
}

/** The obstacles of a shared start; those outside the scene are left out. */
function startObstacles(scene: SimulationScene, rects: readonly SharedSimRect[]): SimObstacle[] {
  return rects
    .filter(
      (r) => insideScene(scene, r.x, r.y) && insideScene(scene, r.x + r.width, r.y + r.height),
    )
    .map((r, i) => ({ ...r, id: `obs-${i + 1}`, color: DEFAULT_OBSTACLE_COLOR }));
}

/** Builds a new scene from the store; with `preservePose`, robots and obstacles stay put. */
function rebuildSimulationScene(preservePose: boolean): void {
  const { manifest, configuration, simBytecode, simBackgroundIndex, simPenDown, simStartLayout } =
    useLabStore.getState();
  const backgrounds = simBackgroundsFor(manifest);
  const previousRobot = preservePose ? currentScene.robots[0] : undefined;
  const scene = new SimulationScene(backgrounds[simBackgroundIndex % backgrounds.length]);
  attachBackgroundSampler(scene);
  if (preservePose) {
    scene.obstacles = currentScene.obstacles.map((obs) => ({ ...obs }));
  } else if (simStartLayout?.obstacles) {
    scene.obstacles = startObstacles(scene, simStartLayout.obstacles);
  }
  const startPose = simStartLayout?.robotPose;
  const robot = scene.addRobot({
    manifest,
    configuration,
    bytecode: simBytecode,
    initialPose: previousRobot
      ? { ...previousRobot.pose }
      : startPose && insideScene(scene, startPose.x, startPose.y)
        ? { ...startPose }
        : undefined,
  });
  if (previousRobot) {
    robot.trail = previousRobot.trail.map((line) => [...line]);
  }
  // What the robot view sets by hand stays, as long as it is the same robot.
  const handSet = currentScene.robots[0];
  if (handSet && handSet.manifest.id === manifest.id) {
    robot.boardInputs = copyBoardInputs(handSet.boardInputs);
    robot.gestures.orientation = handSet.gestures.orientation;
    scene.updateRobotSensors(robot);
  }
  scene.setPenDown(simPenDown);
  currentScene = scene;
  publishSimulationTelemetry();
}

/** Resets the scene, with the robot and obstacles back at their start. */
export function resetSimulationScene(): void {
  rebuildSimulationScene(false);
}

/** Prepares a run from the beginning of the program, leaving the robots where they are. */
export function restartSimulationProgram(): void {
  currentScene.restartProgram(useLabStore.getState().simBytecode);
  publishSimulationTelemetry();
}

/** The name of the language in the language of the user interface. */
function languageName(language: string, locale: string): string {
  try {
    return new Intl.DisplayNames([locale], { type: 'language' }).of(language) ?? language;
  } catch {
    return language;
  }
}

/**
 * Says `speech`, for which the program of `interpreter` waits.
 * @param onSilent Called with the reason if nothing is to be heard.
 */
async function say(
  interpreter: StackMachineInterpreter,
  speech: SimSpeech,
  onSilent: (message: string) => void,
): Promise<void> {
  const { actions } = interpreter.hardwareState;
  const { locale } = useLabStore.getState();
  const startMs = Date.now();
  // A silent text takes its estimated time, as do those that cannot be spoken.
  if (!actions.speakerOn || actions.volume <= 0) return;
  interpreter.setSpeechEnd(speech, Infinity);
  const language = speech.language ?? speechVoiceOfLocale(locale);
  const result = await speechPlayer.speak(speech, language, actions.volume);
  if (result === 'stopped') return;
  const spoken = result === 'spoken';
  interpreter.setSpeechEnd(speech, spoken ? Date.now() : startMs + speechDurationMs(speech));
  if (result === 'no-voice') {
    const params = { language: languageName(language, locale) };
    onSilent(t('SIM_SPEECH_NO_VOICE', params, locale));
  } else if (result === 'failed') {
    onSilent(t('SIM_SPEECH_FAILED', undefined, locale));
  }
}

/** Runs the simulation; mount it exactly once, in `App`. */
export function useSimulationEngine(): void {
  const manifest = useLabStore((s) => s.manifest);
  const configuration = useLabStore((s) => s.configuration);
  const simBytecode = useLabStore((s) => s.simBytecode);
  const simRunning = useLabStore((s) => s.simRunning);
  const simBackgroundIndex = useLabStore((s) => s.simBackgroundIndex);
  const simPenDown = useLabStore((s) => s.simPenDown);
  const simStartLayout = useLabStore((s) => s.simStartLayout);

  // A new robot, background or start layout resets the scene.
  useEffect(() => {
    useLabStore.getState().setSimRunning(false);
    rebuildSimulationScene(false);
  }, [manifest, simBackgroundIndex, simStartLayout]);

  // A new configuration or program rebuilds it, keeping the robot where it is.
  useEffect(() => {
    useLabStore.getState().setSimRunning(false);
    rebuildSimulationScene(true);
  }, [configuration, simBytecode]);

  useEffect(() => {
    currentScene.setPenDown(simPenDown);
  }, [simPenDown]);

  useEffect(() => {
    if (!simRunning) return;
    // Every start runs the program from the beginning, at about 60 fps until it ends.
    restartSimulationProgram();
    const { locale, addSerialMarker } = useLabStore.getState();
    const time = new Date().toLocaleTimeString(locale);
    addSerialMarker('sim', t('SERIAL_SIM_STARTED', { time }, locale));
    // Still within the click that starts the program, as browsers require.
    const { ops } = useLabStore.getState().simBytecode;
    if (ops.some((op) => SOUND_OPCODES.includes(op.opc))) soundPlayer.unlock();
    if (ops.some((op) => op.opc === C.SAY_TEXT_ACTION)) speechPlayer.prepare();
    let lastSound: SimSound | null = null;
    let lastSpeech: SimSpeech | null = null;
    let silenceExplained = false;
    const explainSilence = (message: string) => {
      if (silenceExplained) return;
      silenceExplained = true;
      useLabStore.getState().showToast('warning', message);
    };
    let finished = false;
    let animId = 0;
    const stepFrame = () => {
      currentScene.step(1 / 60, Date.now());
      publishSimulationTelemetry();
      const interpreter = currentScene.robots[0]?.interpreter;
      const actions = interpreter?.hardwareState.actions;
      publishSerialOutput();
      if (actions?.sound && actions.sound !== lastSound) {
        lastSound = actions.sound;
        soundPlayer.play(lastSound, actions.speakerOn ? actions.volume : 0);
      }
      if (actions?.speech && actions.speech !== lastSpeech) {
        lastSpeech = actions.speech;
        void say(interpreter, lastSpeech, explainSilence);
      }
      if (currentScene.isProgramFinished()) {
        finished = true;
        useLabStore.getState().setSimRunning(false);
        return;
      }
      animId = requestAnimationFrame(stepFrame);
    };
    animId = requestAnimationFrame(stepFrame);
    return () => {
      cancelAnimationFrame(animId);
      currentScene.stopProgram();
      speechPlayer.stop();
      // The last sound of a finished program may still play, as the audio output lags behind.
      if (!finished) soundPlayer.stop();
    };
  }, [simRunning]);
}
