import { getRequiredPlatformManifest } from '@edulab/platforms';
import { C } from '@edulab/protocol';
import type { StackMachineInstruction } from '@edulab/protocol';
import { describe, expect, it } from 'vitest';
import {
  matrixDisplayDurationMs,
  matrixDisplayFrame,
  SimulationScene,
  StackMachineInterpreter,
} from '../index.js';
import type { SimDisplay } from '../index.js';

const text = (value: string): StackMachineInstruction => ({
  opc: C.EXPR,
  [C.EXPR]: C.STRING_CONST,
  [C.VALUE]: value,
});

describe('matrixDisplayFrame', () => {
  it('scrolls text through the matrix, 2 empty columns ahead of it', () => {
    const display: SimDisplay = { kind: 'text', text: 'I', sinceMs: 0 };
    // `I` is 3 columns wide, with serifs at top and bottom.
    expect(matrixDisplayFrame(display, 0).map((row) => row.join(''))).toEqual([
      '00999',
      '00090',
      '00090',
      '00090',
      '00999',
    ]);
    expect(matrixDisplayFrame(display, 150).map((row) => row.join(''))[2]).toBe('00900');
    // After the text has left the matrix, it stays empty.
    const end = matrixDisplayDurationMs(display);
    expect(
      matrixDisplayFrame(display, end + 1000)
        .flat()
        .every((level) => level === 0),
    ).toBe(true);
  });

  it('shows characters one after another, then clears the matrix', () => {
    const display: SimDisplay = { kind: 'character', text: 'AB', sinceMs: 0 };
    expect(matrixDisplayDurationMs(display)).toBe(3 * 400);
    expect(matrixDisplayFrame(display, 0)).not.toEqual(matrixDisplayFrame(display, 400));
    expect(
      matrixDisplayFrame(display, 800)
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
    expect(matrixDisplayFrame({ kind: 'image', images: [image], sinceMs: 0 }, 99)).toEqual(image);
    const animation: SimDisplay = { kind: 'animation', images: [image, blank], sinceMs: 0 };
    expect(matrixDisplayDurationMs(animation)).toBe(300);
    expect(matrixDisplayFrame(animation, 160)).toEqual(blank);
  });
});

describe('display on an LED matrix', () => {
  it('lets the program wait while text scrolls', () => {
    const program = { ops: [text('Hi'), { opc: C.SHOW_TEXT_ACTION, [C.MODE]: 'text' }] };
    const matrix = new StackMachineInterpreter(program, undefined, undefined, {
      matrixDisplay: true,
    });
    matrix.stepFrame(0);
    expect(matrix.isTerminated()).toBe(false);
    matrix.stepFrame(matrixDisplayDurationMs(matrix.hardwareState.actions.display));
    expect(matrix.isTerminated()).toBe(true);

    const lcd = new StackMachineInterpreter(program);
    lcd.stepFrame(0);
    expect(lcd.isTerminated()).toBe(true);
    expect(lcd.hardwareState.actions.displayText).toBe('Hi');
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
