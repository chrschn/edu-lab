import { describe, expect, it } from 'vitest';
import {
  BlockPlacementSchema,
  C,
  CategoryIdSchema,
  ProgramNameSchema,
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
});
