import { describe, expect, it } from 'vitest';
import {
  BlockPlacementSchema,
  C,
  CategoryIdSchema,
  ExtensionFilesSchema,
  NeuralNetworkSchema,
  ProgramNameSchema,
  SharedProgramSchema,
  SignUpRequestSchema,
  isValidProgramName,
  numberedProgramName,
  toRobotId,
} from '../index.js';

describe('@edulab/protocol', () => {
  it('validates standard and custom extension categories and single-level subcategory placements', () => {
    expect(CategoryIdSchema.parse('ACTION')).toBe('ACTION');
    expect(CategoryIdSchema.parse('CALLIBOT2')).toBe('CALLIBOT2');

    const placement = BlockPlacementSchema.parse({
      blockType: 'robActions_motorDiff_on_for',
      tier: 'expert',
      category: 'ACTION',
      subcategory: 'DRIVE',
      availabilityRule: { kind: 'always' },
    });
    expect(placement.subcategory).toBe('DRIVE');
    expect(C.DRIVE_ACTION).toBe('DriveAction');
  });

  it('finds robot IDs ignoring case', () => {
    expect(toRobotId('xnn')).toBe('xNN');
    expect(toRobotId('EV3DEV')).toBe('ev3dev');
    expect(toRobotId('ev3')).toBeUndefined();
  });

  it('accepts program names that make file names, dropping trailing spaces', () => {
    expect(isValidProgramName('NEPOprog')).toBe(true);
    expect(isValidProgramName('_Linie_2')).toBe(true);
    expect(isValidProgramName('Größe')).toBe(true);
    expect(isValidProgramName('2fast')).toBe(false);
    expect(isValidProgramName('my line follower')).toBe(true);
    expect(isValidProgramName('Linie (2)')).toBe(true);
    expect(isValidProgramName('Linie (')).toBe(true);
    expect(isValidProgramName('a)(b')).toBe(true);
    expect(isValidProgramName('line-follower-2')).toBe(true);
    expect(isValidProgramName('-dash')).toBe(false);
    expect(isValidProgramName('(2) Linie')).toBe(false);
    expect(isValidProgramName('a/b')).toBe(false);
    expect(ProgramNameSchema.parse('trailing  ')).toBe('trailing');
    expect(isValidProgramName(' leading')).toBe(false);
    expect(isValidProgramName('')).toBe(false);
    expect(isValidProgramName('a'.repeat(80))).toBe(true);
    expect(isValidProgramName('a'.repeat(81))).toBe(false);
    expect(isValidProgramName(`${'a'.repeat(80)}  `)).toBe(true);
  });

  it('numbers program names within the length limit', () => {
    expect(numberedProgramName('Linie', 2)).toBe('Linie (2)');
    const long = numberedProgramName(`${'a'.repeat(74)} bcdef`, 12);
    expect(long).toBe(`${'a'.repeat(74)} (12)`);
    expect(isValidProgramName(long)).toBe(true);
  });

  it('bounds email length, neuron names, extension files, and workspace JSON nesting', () => {
    expect(
      SignUpRequestSchema.safeParse({
        account: 'ada',
        password: 'long enough',
        ageConfirmed16: true,
        email: `${'a'.repeat(250)}@example.org`,
      }).success,
    ).toBe(false);

    expect(
      NeuralNetworkSchema.safeParse({
        inputs: ['n'.repeat(81)],
        hiddenNeurons: [],
        outputs: ['y'],
        weights: [[[1]]],
        biases: [[0]],
        activation: 'linear',
        learningRate: 0.1,
      }).success,
    ).toBe(false);

    expect(ExtensionFilesSchema.safeParse({ '../etc/passwd': 'x' }).success).toBe(false);
    expect(ExtensionFilesSchema.safeParse({ 'ext.cpp': 'int x = 1;' }).success).toBe(true);

    // A 200-block sequential `.next.block` stack is accepted without counting as tree nesting.
    let head: Record<string, unknown> = { type: 'robActions_display_clear' };
    for (let i = 0; i < 200; i++) {
      head = { type: 'robActions_display_clear', next: { block: head } };
    }
    expect(
      SharedProgramSchema.safeParse({
        v: 1,
        robot: 'ev3dev',
        program: { blocks: { languageVersion: 0, blocks: [head] } },
      }).success,
    ).toBe(true);

    // A 5,000-deep nested non-block object is rejected iteratively without RangeError.
    let deep: Record<string, unknown> = { leaf: 1 };
    for (let i = 0; i < 5_000; i++) {
      deep = { child: deep };
    }
    expect(
      SharedProgramSchema.safeParse({
        v: 1,
        robot: 'ev3dev',
        program: deep,
      }).success,
    ).toBe(false);
  });
});
