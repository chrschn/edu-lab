/** The state of the simulation's controls and windows. */
import { blocksSimulationRun } from '@edulab/core-ast';
import { simBackgroundsFor } from '@edulab/platforms';
import type { SharedSimLayout, SimBackgroundId } from '@edulab/protocol';
import type { SceneOrientation } from '../simulation/canvas_renderer.js';
import type { LabSlice } from './lab_state.js';
import { newToast, revealDiagnostics, runError } from './toast_slice.js';

/** Point on the screen in CSS px. */
export interface ScreenPoint {
  x: number;
  y: number;
}

export interface SimulationSlice {
  simRunning: boolean;
  simBackgroundIndex: number;
  /** Where the robot and obstacles start, from a share link; null for the defaults. */
  simStartLayout: Omit<SharedSimLayout, 'background'> | null;
  simPenDown: boolean;
  simOrientation: SceneOrientation;
  simMaximized: boolean;
  /** The background the orientation was last chosen for, by the user or to fit the drawer. */
  simOrientationBackground: SimBackgroundId | null;
  simValuesOpen: boolean;
  simValuesPosition: ScreenPoint | null;
  simValuesSectionsOpen: Record<string, boolean>;
  simRobotViewOpen: boolean;
  simRobotViewPosition: ScreenPoint | null;
  setSimRunning: (running: boolean | ((prev: boolean) => boolean)) => void;
  cycleSimBackground: () => void;
  toggleSimPen: () => void;
  toggleSimMaximized: () => void;
  setSimOrientation: (orientation: SceneOrientation, background: SimBackgroundId | null) => void;
  setSimValuesOpen: (open: boolean | ((prev: boolean) => boolean)) => void;
  setSimValuesPosition: (position: ScreenPoint | null) => void;
  setSimValuesSectionOpen: (sectionId: string, open: boolean) => void;
  setSimRobotViewOpen: (open: boolean | ((prev: boolean) => boolean)) => void;
  setSimRobotViewPosition: (position: ScreenPoint | null) => void;
}

export const createSimulationSlice: LabSlice<SimulationSlice> = (set) => ({
  simRunning: false,
  simBackgroundIndex: 0,
  simStartLayout: null,
  simPenDown: false,
  simOrientation: 'landscape',
  simMaximized: false,
  simOrientationBackground: null,
  simValuesOpen: false,
  simValuesPosition: null,
  simValuesSectionsOpen: {},
  simRobotViewOpen: false,
  simRobotViewPosition: null,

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
          state.diagnostics,
        );
        return {
          simRunning: false,
          statusToast: newToast('error', message, options),
          diagnosticsReveal: revealDiagnostics(state.diagnostics, blocksSimulationRun),
        };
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
  toggleSimMaximized: () => set((state) => ({ simMaximized: !state.simMaximized })),
  setSimOrientation: (simOrientation, simOrientationBackground) =>
    set({ simOrientation, simOrientationBackground }),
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
});
