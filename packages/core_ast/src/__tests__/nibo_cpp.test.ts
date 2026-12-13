import * as fs from 'node:fs';
import * as path from 'node:path';
import { getRequiredPlatformManifest } from '@edulab/platforms';
import type { ConfigurationModel } from '@edulab/protocol';
import { describe, expect, it } from 'vitest';
import type { NepoExpr, NepoStmt } from '../index.js';
import {
  generateTargetSourceCode,
  migrateLegacyXml,
  parseBlocklyWorkspaceToAst,
} from '../index.js';

const rob3rta = getRequiredPlatformManifest('rob3rta');
const preset = rob3rta.presetConfigurations[0].configuration;
const LEGACY_PROGRAMS = path.resolve(import.meta.dirname, 'fixtures/legacy_programs/rob3rta');
const FILES = fs.readdirSync(LEGACY_PROGRAMS).filter((file) => file.endsWith('.xml'));

/** The C++ code of the legacy program `file`. */
function generated(file: string): string {
  const xml = fs.readFileSync(path.join(LEGACY_PROGRAMS, file), 'utf8');
  const program = parseBlocklyWorkspaceToAst(migrateLegacyXml(xml, rob3rta.id).programWorkspace);
  return generateTargetSourceCode(program, preset, rob3rta);
}

/**
 * The calls of the robot's library in `code`, sorted, with the legacy lab's notation of colours
 * and touch pads written as the lab's.
 */
function robotCalls(code: string): string[] {
  const normalized = code
    .replace(/\( (rob\.getTouch\(\w+\)) == true \)/g, '$1')
    .replace(/0x([0-9a-f]{1,2})\b/gi, (_, hex: string) => String(Number.parseInt(hex, 16)));
  const calls = normalized.match(/\b(rob\.\w+|remember|recall)\((?:[^()]|\([^()]*\))*\)/g) ?? [];
  return calls.sort();
}

const meta = (id: string) => ({ blockId: id, blockType: 'test' });
const num = (value: number): NepoExpr => ({ kind: 'NumConst', meta: meta('n'), value });

/** The C++ code of a program of the statements, for the robot. */
function cpp(statements: NepoStmt[], robot: 'rob3rta' | 'bob3' = 'rob3rta'): string {
  const manifest = getRequiredPlatformManifest(robot);
  const config: ConfigurationModel = manifest.presetConfigurations[0].configuration;
  return generateTargetSourceCode(
    {
      robot,
      startMeta: meta('start'),
      globalVariables: [],
      methods: [],
      mainStatements: statements,
    },
    config,
    manifest,
  );
}

describe('C++ of the ROB3RTA', () => {
  it.each(FILES)('%s calls the library as the legacy lab did', (file) => {
    const expected = fs.readFileSync(
      path.join(LEGACY_PROGRAMS, 'expected', file.replace('.xml', '.cpp')),
      'utf8',
    );
    expect(robotCalls(generated(file))).toEqual(robotCalls(expected));
  });

  it('includes the library and has no serial port', () => {
    const code = cpp([]);
    expect(code).toMatch(/^#include "robot.h"\n#include <stdlib.h>\n#include <math.h>\nRobot rob;/);
    expect(code).not.toContain('Serial');
  });

  it('turns the white belly LEDs on without a colour', () => {
    const red: NepoExpr = { kind: 'ColorConst', meta: meta('c'), hexValue: '#ff0000' };
    const code = cpp([
      { kind: 'LedOnActionStmt', meta: meta('on'), port: 'LED_3', color: red },
      { kind: 'LedOnActionStmt', meta: meta('eye'), port: 'EYE_2', color: red },
    ]);
    expect(code).toContain('    rob.setLed(LED_3, ON);');
    expect(code).toContain('    rob.setLed(EYE_2, RGB(255, 0, 0));');
  });

  it('remembers numbers and sends infrared codes', () => {
    const code = cpp([
      { kind: 'RememberStmt', meta: meta('r'), value: num(7) },
      {
        kind: 'IrSendStmt',
        meta: meta('s'),
        dataType: 'NUMBER',
        message: { kind: 'RecallExpr', meta: meta('recall') },
      },
    ]);
    expect(code).toContain('    remember((int)(7));');
    expect(code).toContain('    rob.transmitIRCode(recall());');
  });
});

describe('C++ of the BOB3', () => {
  it('includes its own library and reads its arms', () => {
    const code = cpp(
      [
        {
          kind: 'WaitStmt',
          meta: meta('w'),
          branches: [
            {
              condition: {
                kind: 'SensorExpr',
                meta: meta('arm'),
                sensorType: 'TOUCH',
                mode: 'PRESSED',
                port: 'ARM_1',
              },
              statements: [],
            },
          ],
        },
      ],
      'bob3',
    );
    expect(code).toMatch(/^#include "bob3.h"\nBob3 rob;/);
    expect(code).toContain('(rob.getArm(ARM_1) > 0)');
  });
});
