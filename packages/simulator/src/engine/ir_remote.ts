/** The IR remote of the EV3 infrared sensor in the simulation: its channel and pressed buttons. */
import type { SensorValue } from '../vm/interpreter.js';

/** A button of the remote, as the program's mode names it: left is red, right blue. */
export type SimIrRemoteButton = 'left_up' | 'left_down' | 'right_up' | 'right_down' | 'beacon';

export const SIM_IR_REMOTE_BUTTONS: readonly SimIrRemoteButton[] = [
  'left_up',
  'left_down',
  'right_up',
  'right_down',
  'beacon',
];

/** The channels of the remote's switch. */
export const SIM_IR_REMOTE_CHANNELS: readonly number[] = [1, 2, 3, 4];

/** The remote of one robot. */
export interface SimIrRemote {
  channel: number;
  pressed: Set<SimIrRemoteButton>;
}

/** Whether each button is pressed on each channel, as `<button>_<channel>`. */
export function irRemoteValues(remote: SimIrRemote): Record<string, SensorValue> {
  const values: Record<string, SensorValue> = {};
  for (const channel of SIM_IR_REMOTE_CHANNELS) {
    for (const button of SIM_IR_REMOTE_BUTTONS) {
      values[`${button}_${channel}`] = channel === remote.channel && remote.pressed.has(button);
    }
  }
  return values;
}
