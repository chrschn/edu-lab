/** The link to a physical robot: its state, token and details, and the connect dialog. */
import type { BatteryLevel } from '@edulab/hardware-web';
import type { BatteryType, RobotLinkState } from '@edulab/protocol';
import type { LabSlice } from './lab_state.js';

/** The robot link's state; `none` before the user connected a robot. */
export type RobotLinkDisplayState = RobotLinkState | 'none';

/** How the lab reaches the robot: through the lab server's daemon, or a browser driver. */
export type RobotLinkVia = 'daemon' | 'direct';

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
}

export const NO_ROBOT_LINK: RobotLink = { state: 'none', via: 'daemon', token: null };

export interface RobotLinkSlice {
  robotLink: RobotLink;
  connectDialogOpen: boolean;
  transportUnsupportedOpen: boolean;
  setRobotLink: (link: RobotLink) => void;
  clearRobotLink: () => void;
  setConnectDialogOpen: (open: boolean) => void;
  setTransportUnsupportedOpen: (open: boolean) => void;
}

export const createRobotLinkSlice: LabSlice<RobotLinkSlice> = (set) => ({
  robotLink: NO_ROBOT_LINK,
  connectDialogOpen: false,
  transportUnsupportedOpen: false,
  setRobotLink: (robotLink) => set({ robotLink }),
  clearRobotLink: () => set({ robotLink: NO_ROBOT_LINK }),
  setConnectDialogOpen: (connectDialogOpen) => set({ connectDialogOpen }),
  setTransportUnsupportedOpen: (transportUnsupportedOpen) => set({ transportUnsupportedOpen }),
});
