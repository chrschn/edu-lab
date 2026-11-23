import * as fs from 'node:fs';
import * as path from 'node:path';
import { getRequiredPlatformManifest } from '@edulab/platforms';
import { describe, expect, it } from 'vitest';
import { forEachNode } from '../ast/children.js';
import { generateCppSource, migrateLegacyXml, parseBlocklyWorkspaceToAst } from '../index.js';

// `compiler_workers` compiles these programs with the real compiler.
const FIXTURES = path.join(import.meta.dirname, 'fixtures/legacy_programs/calliope');
const PROGRAMS = ['robot', 'common'].flatMap((folder) =>
  fs.readdirSync(path.join(FIXTURES, folder)).map((file) => path.join(folder, file)),
);

/** Blocks of the legacy lab that only its developers used. */
const DEBUG_BLOCKS: readonly string[] = ['robActions_assert', 'robActions_debug'];

function migrated(file: string) {
  const xml = fs.readFileSync(path.join(FIXTURES, file), 'utf8');
  const { programWorkspace, configuration } = migrateLegacyXml(xml, 'calliope2017NoBlue');
  return { program: parseBlocklyWorkspaceToAst(programWorkspace), configuration };
}

function cpp(file: string): string {
  const { program, configuration } = migrated(file);
  const { codegen } = getRequiredPlatformManifest('calliope2017NoBlue');
  return generateCppSource(program, configuration, codegen);
}

describe('legacy Calliope programs', () => {
  it.each(PROGRAMS)('have no unknown blocks: %s', (file) => {
    const unknown = new Set<string>();
    forEachNode(migrated(file).program, (node) => {
      if (node.kind === 'UnknownStmt' || node.kind === 'UnknownExpr') {
        unknown.add(node.meta.blockType);
      }
    });
    expect([...unknown].filter((type) => !DEBUG_BLOCKS.includes(type))).toEqual([]);
  });

  it('read pins through the generic sensor block', () => {
    const code = cpp('robot/sensor_pins.xml');
    for (const read of [
      '_uBit.io.P0.getAnalogValue() < 30',
      '_uBit.io.P12.getDigitalValue() < 30',
      '_uBit.io.P12.readPulseHigh() < 30',
    ]) {
      expect(code).toContain(read);
    }
  });

  it('write to the configured pins', () => {
    const code = cpp('robot/actors_pins.xml');
    expect(code).toContain('_uBit.io.P0.setAnalogValue(');
    expect(code).toContain('_uBit.io.P16.setDigitalValue(');
  });

  it('run a single motor with the whole driver, two motors with a half each', () => {
    const single = cpp('robot/motor_single.xml');
    expect(single).toContain('_uBit.soundmotor.motorOn(-100);');
    expect(single).toContain('_uBit.soundmotor.motorBreak();');
    expect(single).not.toContain('motorAOn');
    const dual = cpp('robot/motor_dual.xml');
    expect(dual).toContain('_uBit.soundmotor.motorAOn(');
    expect(dual).toContain('    nrf_gpiote_task_configure(0, CALLIOPE_PIN_MOTOR_IN2,');
  });

  it('loop over lists', () => {
    const code = cpp('robot/control.xml');
    expect(code).toContain('for (double ___item : ___numberList) {');
    expect(code).toContain('for (MicroBitImage ___item5 : ___imageList) {');
  });
});
