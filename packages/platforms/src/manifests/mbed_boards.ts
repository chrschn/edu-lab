/** Parts that the micro:bit and the Calliope mini share. */
import type { ConfigComponentInstance, RobotViewKey, RobotViewMatrix } from '@edulab/protocol';
import { builtinComponent } from '../manifest_builders.js';

/** The built-in buttons and sensors of every micro:bit and Calliope mini. */
export function mbedBoardComponents(): Record<string, ConfigComponentInstance> {
  return {
    A: builtinComponent('A', 'btn_a', 'KEYS', { PORT: 'A' }),
    B: builtinComponent('B', 'btn_b', 'KEYS', { PORT: 'B' }),
    _D: builtinComponent('_D', 'disp', 'DISPLAY'),
    _L: builtinComponent('_L', 'light', 'LIGHT'),
    _T: builtinComponent('_T', 'temp', 'TEMPERATURE'),
    _G: builtinComponent('_G', 'gyro', 'GYRO'),
    _C: builtinComponent('_C', 'compass', 'COMPASS'),
    _A: builtinComponent('_A', 'accel', 'ACCELEROMETER'),
  };
}

/** The 5x5 LED matrix in the robot view, from dim to bright. */
export const MBED_MATRIX: RobotViewMatrix = {
  elementId: 'matrix',
  rows: 5,
  columns: 5,
  dimmable: true,
  colors: [
    '#ffe263',
    '#ffe300',
    '#ffdb00',
    '#ffc900',
    '#ffb800',
    '#ff8f00',
    '#ff7100',
    '#ff4c02',
    '#ff0000',
  ],
};

/** Buttons A and B, and both pressed together, in the robot view. */
export const MBED_KEYS: RobotViewKey[] = [
  { ports: ['A'], elementId: 'buttonA' },
  { ports: ['B'], elementId: 'buttonB' },
  { ports: ['A', 'B'], elementId: 'buttonAB' },
];
