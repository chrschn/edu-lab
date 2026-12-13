/** The lab's store: robot, configuration, program, their derived artifacts, and UI state. */
import { create } from 'zustand';
import { createChatSlice } from './chat_slice.js';
import { createCloudSlice } from './cloud_slice.js';
import { createExtensionsSlice } from './extensions_slice.js';
import type { LabState } from './lab_state.js';
import { createLayoutSlice } from './layout_slice.js';
import { createLocaleSlice } from './locale_slice.js';
import { createNeuralNetworkSlice } from './neural_network_slice.js';
import { createProgramSlice } from './program_slice.js';
import { createRobotLinkSlice } from './robot_link_slice.js';
import { createSerialMonitorSlice } from './serial_monitor_slice.js';
import { createSimulationSlice } from './simulation_slice.js';
import { createToastSlice } from './toast_slice.js';

export type { LabState } from './lab_state.js';
export type { ChatEntry } from './chat_slice.js';
export type { AccountDialog, CloudProgram, ProgramDialog, SaveStatus } from './cloud_slice.js';
export type { DrawerId, FloatingWindowId, SectionId, TabId } from './layout_slice.js';
export type {
  RobotLink,
  RobotLinkDisplayState,
  RobotLinkProgress,
  RobotLinkVia,
  TransportProblem,
} from './robot_link_slice.js';
export type { SerialLine, SerialSource } from './serial_monitor_slice.js';
export type { ScreenPoint } from './simulation_slice.js';
export type {
  DiagnosticsReveal,
  StatusToast,
  ToastKind,
  ToastOptions,
  ToastPlacement,
} from './toast_slice.js';
export { isDiagnosticShown, revealDiagnostics, runError } from './toast_slice.js';

export const useLabStore = create<LabState>()((...args) => {
  const state: LabState = {
    ...createLocaleSlice(...args),
    ...createProgramSlice(...args),
    ...createExtensionsSlice(...args),
    ...createLayoutSlice(...args),
    ...createSimulationSlice(...args),
    ...createToastSlice(...args),
    ...createRobotLinkSlice(...args),
    ...createSerialMonitorSlice(...args),
    ...createChatSlice(...args),
    ...createCloudSlice(...args),
    ...createNeuralNetworkSlice(...args),
  };
  // The robot's built-in extensions are always active.
  return { ...state, activeExtensions: [...(state.manifest.builtinExtensions ?? [])] };
});

// A toast with a close condition closes as soon as the condition holds.
useLabStore.subscribe((state) => {
  if (state.statusToast?.closeWhen?.(state)) useLabStore.setState({ statusToast: null });
});
