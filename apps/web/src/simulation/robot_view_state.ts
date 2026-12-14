import type { RobotView } from '@edulab/protocol';
import { configuredLedMatrix } from '@edulab/platforms';
import { ledLit, litMatrixFrame, MATRIX_MAX_BRIGHTNESS, rgbLedKey } from '@edulab/simulator';
import type { MatrixFrame, SimRobotInstance } from '@edulab/simulator';

/** What a robot view shows of the robot at one time. */
export interface RobotViewState {
  matrix?: MatrixFrame;
  leds: Array<string | undefined>;
  lines: string[];
  /** Predefined picture on the display, with its top left corner at x, y. */
  picture?: { name: string; x: number; y: number };
}

/** What `view` shows of `robot` at the time `nowMs`. */
export function robotViewState(
  robot: SimRobotInstance | undefined,
  view: RobotView,
  nowMs: number,
): RobotViewState {
  // Text and pictures are kept after the program ends, until it is started again.
  const actions = robot?.interpreter.hardwareState.actions;
  const display = actions?.display ?? null;
  const showsText = display?.kind === 'text' || display?.kind === 'character';
  // LEDs and the LED matrix go off when the program ends, as on the chassis.
  const lit = robot !== undefined && !robot.interpreter.isTerminated();
  // A matrix module shows nothing unless it is configured.
  const matrixLit = lit && configuredLedMatrix(robot.manifest, robot.configuration) !== undefined;
  return {
    matrix: view.matrix
      ? litMatrixFrame(
          matrixLit ? display : null,
          actions?.displayBrightness ?? MATRIX_MAX_BRIGHTNESS,
          nowMs,
          view.matrix,
        )
      : undefined,
    // An LED set on its own shows that, else what all LEDs of its component were set to.
    leds: (view.leds ?? []).map(({ port, slot, color }) => {
      const led = lit
        ? ((slot !== undefined ? actions?.leds[rgbLedKey(port, slot)] : undefined) ??
          actions?.leds[port])
        : undefined;
      return led && ledLit(led.mode, nowMs) ? (color ?? led.color) : undefined;
    }),
    lines: view.display && showsText ? (actions?.displayText ?? '').split('\n') : [],
    ...(view.display && display?.kind === 'picture'
      ? { picture: { name: display.picture, x: display.x, y: display.y } }
      : {}),
  };
}
