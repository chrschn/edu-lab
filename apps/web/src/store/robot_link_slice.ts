/** The link to a physical robot: its state, token and details, and the connect dialog. */
import type { BatteryLevel } from '@edulab/hardware-web';
import type { BatteryType, RobotLinkState } from '@edulab/protocol';
import type { LabSlice } from './lab_state.js';

/** The robot link's state; `none` before the user connected a robot. */
export type RobotLinkDisplayState = RobotLinkState | 'none';

/** How the lab reaches the robot: through the lab server's daemon, or a browser driver. */
export type RobotLinkVia = 'daemon' | 'direct';

/** What the lab does with the program before the robot runs it. */
export type RobotLinkProgress = { phase: 'compiling' } | { phase: 'sending'; percent: number };

/** Why the program can't be transferred to the robot, which a dialog explains. */
export type TransportProblem =
  | 'NO_BROWSER_API'
  | 'NO_BOARD_SELECTED'
  | 'INTERFACE_OUTDATED'
  | 'PORT_OPEN_FAILED'
  | 'SIMULATION_ONLY';

export interface RobotLink {
  state: RobotLinkDisplayState;
  via: RobotLinkVia;
  token: string | null;
  brickName?: string;
  /** Battery voltage as reported by the robot. */
  batteryVoltage?: string;
  batteryType?: BatteryType;
  /** The charge as robots report it that don't tell their voltage. */
  batteryLevel?: BatteryLevel;
  /** Set while a program is prepared and sent. */
  progress?: RobotLinkProgress;
}

export const NO_ROBOT_LINK: RobotLink = { state: 'none', via: 'daemon', token: null };

export interface RobotLinkSlice {
  robotLink: RobotLink;
  connectDialogOpen: boolean;
  transportProblem: TransportProblem | null;
  /** What the compiler reports about the program, shown in a dialog until it is closed. */
  compilerOutput: string | null;
  setRobotLink: (link: RobotLink) => void;
  clearRobotLink: () => void;
  setConnectDialogOpen: (open: boolean) => void;
  setTransportProblem: (problem: TransportProblem | null) => void;
  setCompilerOutput: (output: string | null) => void;
}

export const createRobotLinkSlice: LabSlice<RobotLinkSlice> = (set) => ({
  robotLink: NO_ROBOT_LINK,
  connectDialogOpen: false,
  transportProblem: null,
  compilerOutput: null,
  setRobotLink: (robotLink) => set({ robotLink }),
  clearRobotLink: () => set({ robotLink: NO_ROBOT_LINK }),
  setConnectDialogOpen: (connectDialogOpen) => set({ connectDialogOpen }),
  setTransportProblem: (transportProblem) => set({ transportProblem }),
  setCompilerOutput: (compilerOutput) => set({ compilerOutput }),
});
