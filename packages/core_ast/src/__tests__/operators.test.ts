import type { CodegenProfile, ConfigurationModel, RobotId } from '@edulab/protocol';
import { getRequiredPlatformManifest } from '@edulab/platforms';
import { describe, expect, it } from 'vitest';
import type { BinaryOp, NepoExpr, NepoProgram } from '../index.js';
import {
  generateAsebaSource,
  generateCppSource,
  generateJavaSource,
  generatePythonSource,
  supportsNode,
} from '../index.js';

const meta = { blockId: 'op', blockType: 'test' };
const ref = (name: string): NepoExpr => ({ kind: 'VarRef', meta, name });
const binary = (op: BinaryOp): NepoExpr => ({
  kind: 'BinaryExpr',
  meta,
  op,
  left: ref('a'),
  right: ref('b'),
});

/** The source of `x := a <op> b` for the robot. */
function source(
  generate: (program: NepoProgram, config: ConfigurationModel, codegen: CodegenProfile) => string,
  robot: RobotId,
  op: BinaryOp,
): string {
  const program: NepoProgram = {
    robot,
    startMeta: meta,
    globalVariables: [],
    methods: [],
    mainStatements: [{ kind: 'AssignStmt', meta, varName: 'x', expr: binary(op) }],
  };
  return generate(program, { robot, components: {} }, getRequiredPlatformManifest(robot).codegen);
}

const PYTHON: Record<BinaryOp, string> = {
  ADD: '(___a + ___b)',
  MINUS: '(___a - ___b)',
  MULTIPLY: '(___a * ___b)',
  DIVIDE: '(___a / ___b)',
  MOD: '(___a % ___b)',
  POWER: '(___a ** ___b)',
  EQ: '(___a == ___b)',
  NEQ: '(___a != ___b)',
  LT: '(___a < ___b)',
  LTE: '(___a <= ___b)',
  GT: '(___a > ___b)',
  GTE: '(___a >= ___b)',
  AND: '(___a and ___b)',
  OR: '(___a or ___b)',
};

const C_FAMILY: Record<BinaryOp, string> = {
  ADD: '(___a + ___b)',
  MINUS: '(___a - ___b)',
  MULTIPLY: '(___a * ___b)',
  DIVIDE: '(___a / ___b)',
  MOD: '(___a % ___b)',
  POWER: '',
  EQ: '(___a == ___b)',
  NEQ: '(___a != ___b)',
  LT: '(___a < ___b)',
  LTE: '(___a <= ___b)',
  GT: '(___a > ___b)',
  GTE: '(___a >= ___b)',
  AND: '(___a && ___b)',
  OR: '(___a || ___b)',
};

const OPS = Object.keys(PYTHON) as BinaryOp[];

describe('binary operators', () => {
  it.each(OPS)('emits %s in Python', (op) => {
    expect(source(generatePythonSource, 'ev3dev', op)).toContain(PYTHON[op]);
  });

  it.each(OPS)('emits %s in C++', (op) => {
    const expected = {
      ...C_FAMILY,
      MOD: 'fmod(___a, ___b)',
      POWER: 'pow(___a, ___b)',
    }[op];
    expect(source(generateCppSource, 'mbot', op)).toContain(expected);
  });

  it.each(OPS)('emits %s in Java', (op) => {
    const expected = { ...C_FAMILY, POWER: '((float) Math.pow(___a, ___b))' }[op];
    expect(source(generateJavaSource, 'ev3lejosv1', op)).toContain(expected);
  });

  it('emits arithmetic in Aseba and rejects the other operators', () => {
    const arithmetic: Partial<Record<BinaryOp, string>> = {
      ADD: '+',
      MINUS: '-',
      MULTIPLY: '*',
      DIVIDE: '/',
      MOD: '%',
    };
    for (const op of OPS) {
      const symbol = arithmetic[op];
      expect(
        supportsNode('aseba', binary(op), getRequiredPlatformManifest('thymio').codegen),
        op,
      ).toBe(symbol !== undefined);
      if (symbol !== undefined) {
        // Aseba has no assignments yet, so the operator goes into a tone's frequency.
        const program: NepoProgram = {
          robot: 'thymio',
          startMeta: meta,
          globalVariables: [],
          methods: [],
          mainStatements: [
            { kind: 'ToneActionStmt', meta, frequency: binary(op), duration: ref('d') },
          ],
        };
        expect(generateAsebaSource(program, { robot: 'thymio', components: {} })).toContain(
          `(___a ${symbol} ___b)`,
        );
      }
    }
  });
});
