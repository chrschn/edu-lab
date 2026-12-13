import type { RobotPluginManifest } from '@edulab/protocol';
import {
  ALL_STANDARD_BLOCKS,
  getRequiredPlatformManifest,
  withoutDecimalBlocks,
} from '@edulab/platforms';
import { describe, expect, it } from 'vitest';
import type { NepoExpr, NepoProgram, NepoStmt } from '../index.js';
import { generatePythonSource, validateProgramAgainstConfiguration } from '../index.js';

const meta = (blockId: string) => ({ blockId, blockType: 'test' });
const num = (value: number, blockId = 'n'): NepoExpr => ({
  kind: 'NumConst',
  meta: meta(blockId),
  value,
});
const print = (value: NepoExpr): NepoStmt => ({
  kind: 'SerialWriteActionStmt',
  meta: meta('print'),
  value,
});

const program = (mainStatements: NepoStmt[]): NepoProgram => ({
  robot: 'ev3dev',
  startMeta: meta('start'),
  globalVariables: [],
  methods: [],
  mainStatements,
});

/** A Python robot that calculates with whole numbers only. */
const ev3dev = getRequiredPlatformManifest('ev3dev');
const manifest: RobotPluginManifest = {
  ...ev3dev,
  displayName: 'Robot',
  hasSimulation: false,
  codegen: { ...ev3dev.codegen, integersOnly: true },
};

const python = (statements: NepoStmt[]) =>
  generatePythonSource(program(statements), { robot: 'ev3dev', components: {} }, manifest.codegen);

const diagnostics = (statements: NepoStmt[]) =>
  validateProgramAgainstConfiguration(
    program(statements),
    { robot: 'ev3dev', components: {} },
    manifest,
  ).diagnostics.filter((d) => d.code === 'DECIMALS_ON_ROBOT' || d.code === 'UNSUPPORTED_ON_ROBOT');

describe('Robots with whole numbers only', () => {
  it('divide whole numbers, rounding down', () => {
    const divide: NepoExpr = {
      kind: 'BinaryExpr',
      meta: meta('div'),
      op: 'DIVIDE',
      left: num(7),
      right: num(2),
    };
    expect(python([print(divide)])).toContain('print((7 // 2))');
  });

  it('read numbers in texts as whole numbers and need no rounding', () => {
    const toNumber: NepoExpr = {
      kind: 'TextToNumberExpr',
      meta: meta('t'),
      value: { kind: 'StringConst', meta: meta('s'), value: '3' },
    };
    const roundUp: NepoExpr = {
      kind: 'MathSingleExpr',
      meta: meta('r'),
      func: 'ROUNDUP',
      arg: num(3),
    };
    const code = python([print(toNumber), print(roundUp)]);
    expect(code).toContain('print(int("3"))');
    expect(code).toContain('print(3)');
    expect(code).not.toContain('math.ceil');
  });

  it('report the blocks that need decimals, and only those', () => {
    const root: NepoExpr = {
      kind: 'MathSingleExpr',
      meta: meta('root'),
      func: 'ROOT',
      arg: num(4),
    };
    const abs: NepoExpr = { kind: 'MathSingleExpr', meta: meta('abs'), func: 'ABS', arg: num(-4) };
    const pi: NepoExpr = { kind: 'MathConst', meta: meta('pi'), constant: 'PI' };
    const found = diagnostics([
      print(num(0.5, 'half')),
      print(num(2, 'two')),
      print(root),
      print(abs),
      print(pi),
    ]);
    expect(found.map((d) => [d.code, d.blockId])).toEqual([
      ['DECIMALS_ON_ROBOT', 'half'],
      ['DECIMALS_ON_ROBOT', 'root'],
      ['DECIMALS_ON_ROBOT', 'pi'],
    ]);
  });

  it('are offered no blocks that only calculate decimals', () => {
    const types = withoutDecimalBlocks(ALL_STANDARD_BLOCKS).map((p) => p.blockType);
    expect(types).not.toContain('math_trig');
    expect(types).not.toContain('math_constant');
    expect(types).not.toContain('math_random_float');
    expect(types).toContain('math_single');
    expect(types).toContain('math_random_int');
  });
});
