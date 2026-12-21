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

const NIBO_ROBOTS = ['rob3rta', 'bob3'] as const;
type NiboRobot = (typeof NIBO_ROBOTS)[number];

/** The folder of the robot's legacy programs, with the legacy lab's code in `expected/`. */
const legacyPrograms = (robot: NiboRobot) =>
  path.resolve(import.meta.dirname, 'fixtures/legacy_programs', robot);

const LEGACY_FILES = NIBO_ROBOTS.flatMap((robot) =>
  fs
    .readdirSync(legacyPrograms(robot))
    .filter((file) => file.endsWith('.xml'))
    .map((file) => [robot, file] as const),
);

/** The C++ code of the robot's legacy program `file`. */
function generated(robot: NiboRobot, file: string): string {
  const manifest = getRequiredPlatformManifest(robot);
  const xml = fs.readFileSync(path.join(legacyPrograms(robot), file), 'utf8');
  const program = parseBlocklyWorkspaceToAst(migrateLegacyXml(xml, robot).programWorkspace);
  return generateTargetSourceCode(
    program,
    manifest.presetConfigurations[0].configuration,
    manifest,
  );
}

/** The zones of a BOB3 arm by the names that the lab's code uses. */
const ARM_ZONES: Record<string, string> = { ARM_TOP: '1', ARM_MIDDLE: '2', ARM_BOTTOM: '3' };

/**
 * The calls of the robot's library in `code`, sorted, with the legacy lab's notation of colours,
 * touch pads and arms written as the lab's; an arm's comparison joins its call, `rob.getArm(1==2)`.
 */
function robotCalls(code: string): string[] {
  const normalized = code
    .replace(/\( (rob\.getTouch\(\w+\)) == true \)/g, '$1')
    .replace(
      /rob\.getArm\((?:ARM_)?(\d)\) (==|>) (\w+)/g,
      (_, arm: string, op: string, zone: string) =>
        `rob.getArm(${arm}${op}${ARM_ZONES[zone] ?? zone})`,
    )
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

describe('C++ of the NIBO robots', () => {
  it.each(LEGACY_FILES)('%s: %s calls the library as the legacy lab did', (robot, file) => {
    const expected = fs.readFileSync(
      path.join(legacyPrograms(robot), 'expected', file.replace('.xml', '.cpp')),
      'utf8',
    );
    expect(robotCalls(generated(robot, file))).toEqual(robotCalls(expected));
  });
});

describe('C++ of the ROB3RTA', () => {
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
  /** Waits until the touch port is touched. */
  const waitForTouch = (port: string): NepoStmt => ({
    kind: 'WaitStmt',
    meta: meta('w'),
    branches: [
      {
        condition: {
          kind: 'SensorExpr',
          meta: meta('arm'),
          sensorType: 'TOUCH',
          mode: 'PRESSED',
          port,
        },
        statements: [],
      },
    ],
  });

  it('includes its own library', () => {
    expect(cpp([], 'bob3')).toMatch(
      /^#include "bob3.h"\n#include <stdlib.h>\n#include <math.h>\nBob3 rob;/,
    );
  });

  it('reads an arm anywhere or in one zone', () => {
    const code = cpp([waitForTouch('ARM_1'), waitForTouch('ARM_2_BOTTOM')], 'bob3');
    expect(code).toContain('(rob.getArm(ARM_1) > 0)');
    expect(code).toContain('(rob.getArm(ARM_2) == ARM_BOTTOM)');
  });

  it('turns the white belly LEDs on without a colour', () => {
    const red: NepoExpr = { kind: 'ColorConst', meta: meta('c'), hexValue: '#ff0000' };
    const code = cpp(
      [{ kind: 'LedOnActionStmt', meta: meta('on'), port: 'LED_4', color: red }],
      'bob3',
    );
    expect(code).toContain('    rob.setLed(LED_4, ON);');
  });

  it.each(NIBO_ROBOTS)('emits start block statements in loop() for %s', (robot) => {
    const red: NepoExpr = { kind: 'ColorConst', meta: meta('c'), hexValue: '#ff0000' };
    const code = cpp(
      [{ kind: 'LedOnActionStmt', meta: meta('on'), port: 'LED_3', color: red }],
      robot,
    );
    const setupBody = code.slice(code.indexOf('void setup()'), code.indexOf('void loop()'));
    const loopBody = code.slice(code.indexOf('void loop()'));
    expect(setupBody).not.toContain('rob.setLed(LED_3, ON);');
    expect(loopBody).toContain('    rob.setLed(LED_3, ON);');
  });

  it.each(NIBO_ROBOTS)('unwraps a top-level forever loop into loop() for %s', (robot) => {
    const red: NepoExpr = { kind: 'ColorConst', meta: meta('c'), hexValue: '#ff0000' };
    const code = cpp(
      [
        {
          kind: 'RepeatStmt',
          meta: meta('loop'),
          mode: 'FOREVER',
          statements: [{ kind: 'LedOnActionStmt', meta: meta('on'), port: 'LED_3', color: red }],
        },
      ],
      robot,
    );
    const loopBody = code.slice(code.indexOf('void loop()'));
    expect(loopBody).toContain('    rob.setLed(LED_3, ON);');
    expect(loopBody).not.toContain('while ( true )');
  });
});
