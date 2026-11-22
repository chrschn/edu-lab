import type { RobotId } from '@edulab/protocol';
import { getRequiredPlatformManifest } from '@edulab/platforms';
import { describe, expect, it } from 'vitest';
import type { NepoExpr, NepoProgram } from '../index.js';
import { generateTargetSourceCode } from '../index.js';

const meta = { blockId: 'b', blockType: 'test' };
const num = (value: number): NepoExpr => ({ kind: 'NumConst', meta, value });
const str = (value: string): NepoExpr => ({ kind: 'StringConst', meta, value });

/** The source code of a program that assigns the four casts to global variables. */
function castsSource(robot: RobotId): string {
  const program: NepoProgram = {
    robot,
    startMeta: meta,
    globalVariables: [
      { meta, name: 's', varType: 'STRING' },
      { meta, name: 'n', varType: 'NUMBER' },
    ],
    methods: [],
    mainStatements: [
      {
        kind: 'AssignStmt',
        meta,
        varName: 's',
        expr: { kind: 'NumberCastExpr', meta, to: 'STRING', value: num(12) },
      },
      {
        kind: 'AssignStmt',
        meta,
        varName: 's',
        expr: { kind: 'NumberCastExpr', meta, to: 'CHAR', value: num(65) },
      },
      {
        kind: 'AssignStmt',
        meta,
        varName: 'n',
        expr: { kind: 'TextToNumberExpr', meta, value: str('42') },
      },
      {
        kind: 'AssignStmt',
        meta,
        varName: 'n',
        expr: { kind: 'CharCodeExpr', meta, text: str('abc'), index: num(1) },
      },
    ],
  };
  const manifest = getRequiredPlatformManifest(robot);
  return generateTargetSourceCode(
    program,
    manifest.presetConfigurations[0].configuration,
    manifest,
  );
}

describe('type casts', () => {
  it('generate Python', () => {
    const code = castsSource('microbit');
    expect(code).toContain('str(12)');
    expect(code).toContain('chr(int(65))');
    expect(code).toContain('float("42")');
    expect(code).toContain('ord("abc"[int(1)])');
  });

  it('generate Java', () => {
    const code = castsSource('ev3lejosv1');
    expect(code).toContain('String.valueOf(12f)');
    expect(code).toContain('String.valueOf((char) (int) (65f))');
    expect(code).toContain('Float.parseFloat("42")');
    expect(code).toContain('((int) "abc".charAt((int) (1f)))');
  });

  it('generate C++ for the Calliope mini', () => {
    const code = castsSource('calliope2017');
    expect(code).toContain('ManagedString(12)');
    expect(code).toContain('ManagedString((char) (int) (65))');
    expect(code).toContain('std::atof((ManagedString("42")).toCharArray())');
    expect(code).toContain('((int) (ManagedString("abc")).charAt((int) (1)))');
  });
});
