import { getRequiredPlatformManifest } from '@edulab/platforms';
import { C } from '@edulab/protocol';
import type { MatrixSize, StackMachineInstruction } from '@edulab/protocol';
import { describe, expect, it } from 'vitest';
import {
  litMatrixFrame,
  matrixDisplayDurationMs,
  matrixDisplayFrame,
  SimulationScene,
  StackMachineInterpreter,
} from '../index.js';
import type { SimDisplay, SimHardwareState } from '../index.js';

const FIVE: MatrixSize = { rows: 5, columns: 5 };
/** Options of an interpreter whose robot has a 5×5 LED matrix. */
const WITH_MATRIX = { matrixDisplay: FIVE };

const text = (value: string): StackMachineInstruction => ({
  opc: C.EXPR,
  [C.EXPR]: C.STRING_CONST,
  [C.VALUE]: value,
});

describe('matrixDisplayFrame', () => {
  it('scrolls text through the matrix, 2 empty columns ahead of it', () => {
    const display: SimDisplay = { kind: 'text', text: 'I', sinceMs: 0 };
    // `I` is 3 columns wide, with serifs at top and bottom.
    expect(matrixDisplayFrame(display, 0, FIVE).map((row) => row.join(''))).toEqual([
      '00999',
      '00090',
      '00090',
      '00090',
      '00999',
    ]);
    expect(matrixDisplayFrame(display, 150, FIVE).map((row) => row.join(''))[2]).toBe('00900');
    // After the text has left the matrix, it stays empty.
    const end = matrixDisplayDurationMs(display, FIVE);
    expect(
      matrixDisplayFrame(display, end + 1000, FIVE)
        .flat()
        .every((level) => level === 0),
    ).toBe(true);
  });

  it('shows characters one after another, then clears the matrix', () => {
    const display: SimDisplay = { kind: 'character', text: 'AB', sinceMs: 0 };
    expect(matrixDisplayDurationMs(display, FIVE)).toBe(3 * 400);
    expect(matrixDisplayFrame(display, 0, FIVE)).not.toEqual(
      matrixDisplayFrame(display, 400, FIVE),
    );
    expect(
      matrixDisplayFrame(display, 800, FIVE)
        .flat()
        .every((level) => level === 0),
    ).toBe(true);
  });

  it('shows images by rows and steps through animations', () => {
    const image = [
      [9, 0, 0, 0, 0],
      [0, 5, 0, 0, 0],
      [0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0],
      [0, 0, 0, 0, 1],
    ];
    const blank = image.map((row) => row.map(() => 0));
    expect(matrixDisplayFrame({ kind: 'image', images: [image], sinceMs: 0 }, 99, FIVE)).toEqual(
      image,
    );
    const animation: SimDisplay = { kind: 'animation', images: [image, blank], sinceMs: 0 };
    expect(matrixDisplayDurationMs(animation, FIVE)).toBe(300);
    expect(matrixDisplayFrame(animation, 160, FIVE)).toEqual(blank);
  });

  it('fits text and images to a 16 × 8 matrix', () => {
    const wide: MatrixSize = { rows: 8, columns: 16 };
    const display: SimDisplay = { kind: 'text', text: 'I', sinceMs: 0 };
    // The 5 rows high font sits in the middle, one row closer to the bottom.
    expect(matrixDisplayFrame(display, 0, wide).map((row) => row.join(''))).toEqual([
      '0000000000000000',
      '0000000000000000',
      '0099900000000000',
      '0009000000000000',
      '0009000000000000',
      '0009000000000000',
      '0099900000000000',
      '0000000000000000',
    ]);
    const end = matrixDisplayDurationMs(display, wide);
    expect(
      matrixDisplayFrame(display, end, wide)
        .flat()
        .every((level) => level === 0),
    ).toBe(true);
    // A smaller image is filled up with dark pixels.
    const frame = matrixDisplayFrame({ kind: 'image', images: [[[9]]], sinceMs: 0 }, 0, wide);
    expect(frame).toHaveLength(8);
    expect(frame[0]).toHaveLength(16);
    expect(frame.flat().filter((level) => level > 0)).toEqual([9]);
  });
});

describe('text at a position', () => {
  const at = (value: string, col: number, row: number): StackMachineInstruction[] => [
    text(value),
    { opc: C.EXPR, [C.EXPR]: C.NUM_CONST, [C.VALUE]: col },
    { opc: C.EXPR, [C.EXPR]: C.NUM_CONST, [C.VALUE]: row },
    { opc: C.SHOW_TEXT_ACTION, [C.MODE]: 'text', [C.POSITION]: true },
  ];

  it('stays on the display until other text overwrites it', () => {
    const vm = new StackMachineInterpreter({
      ops: [...at('Hello', 0, 0), ...at('EV3', 2, 2), ...at('ya', 3, 0)],
    });
    vm.stepFrame(0);
    expect(vm.hardwareState.actions.displayText).toBe('Helya\n\n  EV3');
  });

  it('starts over once the display is cleared', () => {
    const vm = new StackMachineInterpreter({
      ops: [...at('Hello', 0, 0), { opc: C.CLEAR_DISPLAY_ACTION }, ...at('Hi', 1, 1)],
    });
    vm.stepFrame(0);
    expect(vm.hardwareState.actions.displayText).toBe('\n Hi');
  });
});

describe('display on an LED matrix', () => {
  it('lets the program wait while text scrolls', () => {
    const program = { ops: [text('Hi'), { opc: C.SHOW_TEXT_ACTION, [C.MODE]: 'text' }] };
    const matrix = new StackMachineInterpreter(program, undefined, undefined, WITH_MATRIX);
    matrix.stepFrame(0);
    expect(matrix.isTerminated()).toBe(false);
    matrix.stepFrame(matrixDisplayDurationMs(matrix.hardwareState.actions.display, FIVE));
    expect(matrix.isTerminated()).toBe(true);

    const lcd = new StackMachineInterpreter(program);
    lcd.stepFrame(0);
    expect(lcd.isTerminated()).toBe(true);
    expect(lcd.hardwareState.actions.displayText).toBe('Hi');
  });
});

describe('an LED matrix module', () => {
  it('shows text only while it is configured, on all its 16 × 8 LEDs', () => {
    const manifest = getRequiredPlatformManifest('mbot');
    const configuration = manifest.presetConfigurations[0].configuration;
    const ops = [text('Hi'), { opc: C.SHOW_TEXT_ACTION, [C.MODE]: 'text' }];
    const run = (withMatrix: boolean) => {
      const components = Object.fromEntries(
        Object.entries(configuration.components).filter(
          ([, c]) => withMatrix || c.componentType !== 'LEDMATRIX',
        ),
      );
      const scene = new SimulationScene();
      const robot = scene.addRobot({
        manifest,
        configuration: { ...configuration, components },
        bytecode: { ops },
      });
      scene.step(1 / 60, 0);
      return robot;
    };
    // The program waits while the text scrolls through the matrix.
    expect(run(true).interpreter.isTerminated()).toBe(false);
    expect(run(false).interpreter.isTerminated()).toBe(true);
  });
});

describe('LEDs of a matrix display', () => {
  const num = (value: number): StackMachineInstruction => ({
    opc: C.EXPR,
    [C.EXPR]: C.NUM_CONST,
    [C.VALUE]: value,
  });
  /** Reads the brightness of the LED at x, y of the display in `state`, as shown text. */
  const read = (state: SimHardwareState, x: number, y: number) => {
    const reader = new StackMachineInterpreter(
      {
        ops: [
          num(x),
          num(y),
          { opc: C.DISPLAY_GET_PIXEL_BRIGHTNESS_ACTION },
          { opc: C.SHOW_TEXT_ACTION, [C.MODE]: 'text' },
        ],
      },
      structuredClone(state),
      undefined,
      WITH_MATRIX,
    );
    reader.stepFrame(0);
    return reader.hardwareState.actions.displayText;
  };

  it('are set and read with brightness 0 to 9, x and y from 0', () => {
    const matrix = new StackMachineInterpreter(
      {
        ops: [
          num(1),
          num(0),
          num(9),
          { opc: C.DISPLAY_SET_PIXEL_BRIGHTNESS_ACTION },
          num(4),
          num(4),
          num(3.6),
          { opc: C.DISPLAY_SET_PIXEL_BRIGHTNESS_ACTION },
          // LEDs outside the display are ignored, brightnesses clamped.
          num(5),
          num(0),
          num(9),
          { opc: C.DISPLAY_SET_PIXEL_BRIGHTNESS_ACTION },
          num(0),
          num(0),
          num(20),
          { opc: C.DISPLAY_SET_PIXEL_BRIGHTNESS_ACTION },
        ],
      },
      undefined,
      undefined,
      WITH_MATRIX,
    );
    matrix.stepFrame(0);
    expect(matrix.isTerminated()).toBe(true);
    const state = matrix.hardwareState;
    expect(matrixDisplayFrame(state.actions.display, 0, FIVE).map((r) => r.join(''))).toEqual([
      '99000',
      '00000',
      '00000',
      '00000',
      '00004',
    ]);
    expect([read(state, 1, 0), read(state, 4, 4), read(state, 2, 2), read(state, 5, 0)]).toEqual([
      '9',
      '4',
      '0',
      '0',
    ]);
  });

  it('are dimmed together by the display brightness, which get pixel ignores', () => {
    const dimmed = new StackMachineInterpreter({
      ops: [
        { opc: C.DISPLAY_GET_BRIGHTNESS_ACTION },
        { opc: C.SHOW_TEXT_ACTION, [C.MODE]: 'text' },
      ],
    });
    dimmed.stepFrame(0);
    // The display starts at full brightness.
    expect(dimmed.hardwareState.actions.displayText).toBe('9');

    const matrix = new StackMachineInterpreter(
      {
        ops: [
          num(0),
          num(0),
          num(9),
          { opc: C.DISPLAY_SET_PIXEL_BRIGHTNESS_ACTION },
          num(1),
          num(0),
          num(2),
          { opc: C.DISPLAY_SET_PIXEL_BRIGHTNESS_ACTION },
          num(3),
          { opc: C.DISPLAY_SET_BRIGHTNESS_ACTION },
        ],
      },
      undefined,
      undefined,
      WITH_MATRIX,
    );
    matrix.stepFrame(0);
    const { display, displayBrightness } = matrix.hardwareState.actions;
    expect(displayBrightness).toBe(3);
    expect(litMatrixFrame(display, displayBrightness, 0, FIVE)[0]).toEqual([3, 1, 0, 0, 0]);
    expect(read(matrix.hardwareState, 0, 0)).toBe('9');
    const reader = new StackMachineInterpreter(
      {
        ops: [
          { opc: C.DISPLAY_GET_BRIGHTNESS_ACTION },
          { opc: C.SHOW_TEXT_ACTION, [C.MODE]: 'text' },
        ],
      },
      structuredClone(matrix.hardwareState),
    );
    reader.stepFrame(0);
    expect(reader.hardwareState.actions.displayText).toBe('3');
  });
});

describe('images made from others', () => {
  const num = (value: number): StackMachineInstruction => ({
    opc: C.EXPR,
    [C.EXPR]: C.NUM_CONST,
    [C.VALUE]: value,
  });
  const grid = (rows: string[]) => rows.map((row) => [...row].map(Number));
  const IMAGE = ['90000', '05000', '00000', '00000', '00001'];
  /** The rows of the display after showing the image changed by `ops`. */
  const shown = (image: unknown, ops: StackMachineInstruction[]) => {
    const matrix = new StackMachineInterpreter({
      ops: [
        { opc: C.EXPR, [C.EXPR]: C.IMAGE_CONST, [C.VALUE]: image },
        ...ops,
        { opc: C.SHOW_IMAGE_ACTION, [C.MODE]: 'image' },
      ],
    });
    matrix.stepFrame(0);
    expect(matrix.isTerminated()).toBe(true);
    return matrixDisplayFrame(matrix.hardwareState.actions.display, 0, FIVE).map((r) => r.join(''));
  };
  const shift = (direction: string, count: number) =>
    shown(grid(IMAGE), [num(count), { opc: C.IMAGE_SHIFT_ACTION, [C.DIRECTION]: direction }]);

  it('have bright and dark swapped, and leave the original as it was', () => {
    const image = grid(IMAGE);
    expect(shown(image, [{ opc: C.IMAGE_INVERT_ACTION }])).toEqual([
      '09999',
      '94999',
      '99999',
      '99999',
      '99998',
    ]);
    expect(image).toEqual(grid(IMAGE));
  });

  it('are shifted in each direction, dark where nothing moves in', () => {
    expect(shift('up', 1)).toEqual(['05000', '00000', '00000', '00001', '00000']);
    expect(shift('down', 1)).toEqual(['00000', '90000', '05000', '00000', '00000']);
    expect(shift('left', 1)).toEqual(['00000', '50000', '00000', '00000', '00010']);
    expect(shift('right', 2)).toEqual(['00900', '00050', '00000', '00000', '00000']);
  });

  it('are shifted by rounded, negative and large numbers', () => {
    expect(shift('up', 0)).toEqual(IMAGE);
    expect(shift('up', 0.5)).toEqual(shift('up', 1));
    expect(shift('left', -2)).toEqual(shift('right', 2));
    expect(shift('down', 100)).toEqual(new Array(5).fill('00000'));
  });

  it('are blank if there is no image', () => {
    expect(shown(0, [{ opc: C.IMAGE_INVERT_ACTION }])).toEqual(new Array(5).fill('00000'));
  });
});

describe('EV3 pictures', () => {
  it('show a predefined picture at x, y instead of text', () => {
    const num = (value: number): StackMachineInstruction => ({
      opc: C.EXPR,
      [C.EXPR]: C.NUM_CONST,
      [C.VALUE]: value,
    });
    const lcd = new StackMachineInterpreter({
      ops: [
        text('Hi'),
        { opc: C.SHOW_TEXT_ACTION, [C.MODE]: 'text' },
        num(10),
        num(20),
        { opc: C.SHOW_PICTURE_ACTION, [C.PICTURE]: 'TACHO' },
      ],
    });
    lcd.stepFrame(0);
    expect(lcd.isTerminated()).toBe(true);
    expect(lcd.hardwareState.actions.displayText).toBe('');
    expect(lcd.hardwareState.actions.display).toEqual({
      kind: 'picture',
      picture: 'TACHO',
      x: 10,
      y: 20,
      sinceMs: 0,
    });
  });
});

describe('buttons', () => {
  it('are read as pressed while held down, also after a restart', () => {
    const manifest = getRequiredPlatformManifest('calliope2017NoBlue');
    const scene = new SimulationScene();
    const ops: StackMachineInstruction[] = [
      { opc: C.GET_SAMPLE, [C.SENSOR_TYPE]: C.KEYS, [C.SENSOR_MODE]: 'pressed', [C.PORT]: 'A' },
      { opc: C.ASSIGN_STMT, [C.NAME]: 'a' },
    ];
    const robot = scene.addRobot({
      manifest,
      configuration: manifest.presetConfigurations[0].configuration,
      bytecode: { ops },
    });
    scene.step(1 / 60, 0);
    expect(robot.interpreter.getVariable('a')).toBe(false);

    scene.setKeyPressed(robot, 'A', true);
    scene.restartProgram({ ops });
    scene.step(1 / 60, 17);
    expect(robot.interpreter.getVariable('a')).toBe(true);
  });

  it('report any button as pressed while one of them is held', () => {
    const manifest = getRequiredPlatformManifest('calliope2017NoBlue');
    const scene = new SimulationScene();
    const ops: StackMachineInstruction[] = [
      { opc: C.GET_SAMPLE, [C.SENSOR_TYPE]: C.KEYS, [C.SENSOR_MODE]: 'pressed', [C.PORT]: C.ANY },
      { opc: C.ASSIGN_STMT, [C.NAME]: 'any' },
    ];
    const robot = scene.addRobot({
      manifest,
      configuration: manifest.presetConfigurations[0].configuration,
      bytecode: { ops },
    });
    scene.step(1 / 60, 0);
    expect(robot.interpreter.getVariable('any')).toBe(false);

    scene.setKeyPressed(robot, 'B', true);
    scene.restartProgram({ ops });
    scene.step(1 / 60, 17);
    expect(robot.interpreter.getVariable('any')).toBe(true);
  });
});
