/** How the chassis shows the robot's state: sensor readings and lit LEDs. */
import { configuredLedMatrix } from '@edulab/platforms';
import { litMatrixFrame } from './matrix_display.js';
import type { SimRobotInstance } from './sim_scene.js';

/** When a flashing LED is lit, as intervals of its 1s cycle. */
const LED_BLINK_LIT_INTERVALS: Readonly<Record<string, ReadonlyArray<readonly [number, number]>>> =
  {
    flash: [[0.5, 1]],
    reset: [[0.5, 1]],
    double_flash: [
      [0.5, 0.67],
      [0.83, 1],
    ],
  };

/** Whether an LED in `mode` is lit at the time `nowMs`. */
export function ledLit(mode: string, nowMs: number): boolean {
  if (mode === 'off') return false;
  const intervals = LED_BLINK_LIT_INTERVALS[mode];
  if (!intervals) return true;
  const phase = (nowMs / 1000) % 1;
  return intervals.some(([from, to]) => phase >= from && phase < to);
}

/** Fills of the chassis SVG elements by ID, showing the sensor readings and lit LEDs at `nowMs`. */
export function chassisFills(robot: SimRobotInstance, nowMs = 0): Record<string, string> {
  const fills = { ...robot.sensorFills };
  // Without a fill, LEDs keep the look of the SVG once the program has ended.
  if (robot.interpreter.isTerminated()) return fills;
  const leds = robot.interpreter.hardwareState.actions.leds;
  for (const [port, elementId] of Object.entries(robot.chassis.ids.leds)) {
    const led = leds[port];
    if (led && ledLit(led.mode, nowMs)) fills[elementId] = led.color;
  }
  return fills;
}

/** Colors of the LEDs of at `nowMs` by child index, `undefined` for unlit; empty w/o LED matrix. */
export function chassisMatrixFills(robot: SimRobotInstance, nowMs = 0): Array<string | undefined> {
  const matrix = configuredLedMatrix(robot.manifest, robot.configuration);
  const cells = robot.chassisGeometry.matrixCells;
  // Once the program has ended, all LEDs are drawn as in the SVG again, like the other LEDs.
  if (!matrix || !cells || robot.interpreter.isTerminated()) return [];
  const { colors } = matrix;
  const { display, displayBrightness } = robot.interpreter.hardwareState.actions;
  const frame = litMatrixFrame(display, displayBrightness, nowMs, matrix);
  const fills: Array<string | undefined> = [];
  cells.forEach((row, r) =>
    row.forEach((child, c) => {
      const level = frame[r]?.[c] ?? 0;
      fills[child] = level > 0 ? colors[level - 1] : undefined;
    }),
  );
  return fills;
}
