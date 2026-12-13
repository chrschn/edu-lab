/** The state of the lab, composed of one slice per concern. */
import type { StateCreator } from 'zustand';
import type { ChatSlice } from './chat_slice.js';
import type { CloudSlice } from './cloud_slice.js';
import type { ExtensionsSlice } from './extensions_slice.js';
import type { LayoutSlice } from './layout_slice.js';
import type { LocaleSlice } from './locale_slice.js';
import type { NeuralNetworkSlice } from './neural_network_slice.js';
import type { ProgramSlice } from './program_slice.js';
import type { RobotLinkSlice } from './robot_link_slice.js';
import type { SerialMonitorSlice } from './serial_monitor_slice.js';
import type { SimulationSlice } from './simulation_slice.js';
import type { ToastSlice } from './toast_slice.js';

export type LabState = LocaleSlice &
  ProgramSlice &
  ExtensionsSlice &
  LayoutSlice &
  SimulationSlice &
  ToastSlice &
  RobotLinkSlice &
  SerialMonitorSlice &
  ChatSlice &
  CloudSlice &
  NeuralNetworkSlice;

/** Creates one slice of the lab's state, with access to the whole state. */
export type LabSlice<T> = StateCreator<LabState, [], [], T>;
