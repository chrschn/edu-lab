/** Simulation engine: owns the {@link SimulationScene} and advances it in time. */
import { simBackgroundsFor } from '@edulab/platforms';
import { SimulationScene } from '@edulab/simulator';
import { useEffect } from 'react';
import { create } from 'zustand';
import { useLabStore } from '../store/use_lab_store.js';
import { attachBackgroundSampler } from './background_images.js';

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

/** Builds a new scene from the store; with `preservePose`, robots and obstacles stay put. */
function rebuildSimulationScene(preservePose: boolean): void {
  const { manifest, configuration, simBytecode, simBackgroundIndex, simPenDown } =
    useLabStore.getState();
  const backgrounds = simBackgroundsFor(manifest);
  const previousRobot = preservePose ? currentScene.robots[0] : undefined;
  const scene = new SimulationScene(backgrounds[simBackgroundIndex % backgrounds.length]);
  attachBackgroundSampler(scene);
  if (preservePose) {
    scene.obstacles = currentScene.obstacles.map((obs) => ({ ...obs }));
  }
  const robot = scene.addRobot({
    manifest,
    configuration,
    bytecode: simBytecode,
    initialPose: previousRobot ? { ...previousRobot.pose } : undefined,
  });
  if (previousRobot) {
    robot.trail = previousRobot.trail.map((line) => [...line]);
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

/** Runs the simulation; mount it exactly once, in `App`. */
export function useSimulationEngine(): void {
  const manifest = useLabStore((s) => s.manifest);
  const configuration = useLabStore((s) => s.configuration);
  const simBytecode = useLabStore((s) => s.simBytecode);
  const simRunning = useLabStore((s) => s.simRunning);
  const simBackgroundIndex = useLabStore((s) => s.simBackgroundIndex);
  const simPenDown = useLabStore((s) => s.simPenDown);

  // A new robot or background resets the scene.
  useEffect(() => {
    useLabStore.getState().setSimRunning(false);
    rebuildSimulationScene(false);
  }, [manifest, simBackgroundIndex]);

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
    let animId = 0;
    const stepFrame = () => {
      currentScene.step(1 / 60, Date.now());
      publishSimulationTelemetry();
      if (currentScene.isProgramFinished()) {
        useLabStore.getState().setSimRunning(false);
        return;
      }
      animId = requestAnimationFrame(stepFrame);
    };
    animId = requestAnimationFrame(stepFrame);
    return () => {
      cancelAnimationFrame(animId);
      currentScene.stopProgram();
    };
  }, [simRunning]);
}
