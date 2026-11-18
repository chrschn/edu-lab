/** The link to a physical robot: its state, token and details, and the connect dialog. */
import type { BatteryType, RobotLinkState } from '@edulab/protocol';
import type { LabSlice } from './lab_state.js';

/** The robot link's state; `none` before the user connected a robot. */
export type RobotLinkDisplayState = RobotLinkState | 'none';

export interface RobotLink {
  state: RobotLinkDisplayState;
  /** The token the user approved; null without a link. */
  token: string | null;
  brickName?: string;
  /** Battery voltage as reported by the robot. */
  battery?: string;
  batteryType?: BatteryType;
}

export const NO_ROBOT_LINK: RobotLink = { state: 'none', token: null };

export interface RobotLinkSlice {
  robotLink: RobotLink;
  connectDialogOpen: boolean;
  setRobotLink: (link: RobotLink) => void;
  clearRobotLink: () => void;
  setConnectDialogOpen: (open: boolean) => void;
}

export const createRobotLinkSlice: LabSlice<RobotLinkSlice> = (set) => ({
  robotLink: NO_ROBOT_LINK,
  connectDialogOpen: false,
  setRobotLink: (robotLink) => set({ robotLink }),
  clearRobotLink: () => set({ robotLink: NO_ROBOT_LINK }),
  setConnectDialogOpen: (connectDialogOpen) => set({ connectDialogOpen }),
});
