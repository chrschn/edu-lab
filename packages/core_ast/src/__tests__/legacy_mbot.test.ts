import * as fs from 'node:fs';
import * as path from 'node:path';
import { getRequiredPlatformManifest } from '@edulab/platforms';
import { describe, expect, it } from 'vitest';
import { C } from '@edulab/protocol';
import {
  blocksSimulationRun,
  generateStackMachineBytecode,
  migrateLegacyXml,
  parseBlocklyWorkspaceToAst,
  validateConfiguration,
  validateProgramAgainstConfiguration,
} from '../index.js';

const CONFIGURATION = fs.readFileSync(
  path.resolve(import.meta.dirname, 'fixtures/legacy_configurations/mbot.xml'),
  'utf8',
);

/** A legacy mBot program with the statements, in the configuration of the fixture. */
function legacyProgram(statements: string): string {
  const config = /<block_set[\s\S]*<\/block_set>/.exec(CONFIGURATION)?.[0] ?? '';
  return `<export xmlns="http://de.fhg.iais.roberta.blockly"><program><block_set robottype="mbot" xmlversion="3.1"><instance x="0" y="0"><block type="robControls_start_ardu" id="start"></block>${statements}</instance></block_set></program><config>${config}</config></export>`;
}

describe('legacy mBot projects', () => {
  it('get the built-in parts of the mCore board besides their own', () => {
    const { configuration } = migrateLegacyXml(CONFIGURATION, 'mbot');
    const builtins = Object.values(configuration.components)
      .filter((c) => c.isBuiltin)
      .map((c) => `${c.name}:${c.componentType}`);
    expect(builtins).toEqual([
      'BUTTON:KEYS',
      '_B:BUZZER',
      'RGB_L:RGBLED',
      'RGB_R:RGBLED',
      '_IR:IR_TRANSCEIVER',
      'INTERNAL:LIGHT',
    ]);
    expect(validateConfiguration(configuration, getRequiredPlatformManifest('mbot'))).toEqual([]);
  });

  it('keep their LED, matrix and light blocks as the common blocks', () => {
    const image = Array.from({ length: 8 }, (_, row) =>
      Array.from(
        { length: 16 },
        (_, column) =>
          `<field name="P${column}${row}">${column === 15 && row === 0 ? '#' : ''}</field>`,
      ).join(''),
    ).join('');
    const xml = legacyProgram(
      [
        '<block type="actions_rgbLed_on_mbot" id="on"><field name="ACTORPORT">2</field><value name="COLOUR"><block type="robColour_picker" id="c"><field name="COLOUR">#cc0000</field></block></value></block>',
        '<block type="actions_rgbLed_off_mbot" id="off"><field name="ACTORPORT">1</field></block>',
        `<block type="mBotActions_display_image" id="show"><mutation type="IMAGE"></mutation><field name="TYPE">IMAGE</field><field name="ACTORPORT">1</field><value name="VALUE"><block type="mBotImage_image" id="img">${image}</block></value></block>`,
        '<block type="mBotActions_display_text" id="text"><field name="TYPE">TEXT</field><field name="ACTORPORT">1</field><value name="OUT"><block type="robSensors_light_getSample" id="light"><mutation mode="LIGHT"></mutation><field name="MODE">LIGHT</field><field name="SENSORPORT">6</field><field name="SLOT"></field></block></value></block>',
      ].join(''),
    );
    const { programWorkspace, configuration } = migrateLegacyXml(xml, 'mbot');
    const program = parseBlocklyWorkspaceToAst(programWorkspace);
    expect(program.mainStatements).toMatchObject([
      { kind: 'LedOnActionStmt', port: 'RGB_L' },
      { kind: 'LedOffActionStmt', port: 'RGB_R' },
      { kind: 'DisplayImageActionStmt', image: { kind: 'ImageConst' } },
      { kind: 'DisplayTextActionStmt', text: { kind: 'SensorExpr', port: 'INTERNAL' } },
    ]);
    const shown = program.mainStatements[2];
    if (shown.kind !== 'DisplayImageActionStmt' || shown.image.kind !== 'ImageConst') return;
    expect(shown.image.grid).toHaveLength(8);
    expect(shown.image.grid[0][15]).toBe(9);
    const { diagnostics } = validateProgramAgainstConfiguration(
      program,
      configuration,
      getRequiredPlatformManifest('mbot'),
    );
    expect(diagnostics.filter((d) => d.code === 'MISSING_CONFIG_COMPONENT')).toEqual([]);
  });

  it('send and receive infrared texts, which the simulation only stands in for', () => {
    const xml = legacyProgram(
      [
        '<block type="robCommunication_ir_sendBlock" id="send"><value name="sendData"><block type="robCommunication_ir_receiveBlock" id="receive"></block></value></block>',
        '<block type="mBotActions_display_text" id="text"><field name="TYPE">TEXT</field><field name="ACTORPORT">1</field><value name="OUT"><block type="robCommunication_ir_receiveBlock" id="shown"></block></value></block>',
      ].join(''),
    );
    const { programWorkspace, configuration } = migrateLegacyXml(xml, 'mbot');
    const program = parseBlocklyWorkspaceToAst(programWorkspace);
    expect(program.mainStatements).toMatchObject([
      { kind: 'IrSendStmt', message: { kind: 'IrReceiveExpr' } },
      { kind: 'DisplayTextActionStmt', text: { kind: 'IrReceiveExpr' } },
    ]);
    const { diagnostics } = validateProgramAgainstConfiguration(
      program,
      configuration,
      getRequiredPlatformManifest('mbot'),
    );
    // The mBot's C++ doesn't send infrared texts yet, which doesn't keep the simulation from
    // running them as stand-ins: receiving returns an empty text.
    expect(diagnostics.filter(blocksSimulationRun)).toEqual([]);
    const ops = generateStackMachineBytecode(program, configuration).ops;
    expect(ops).toContainEqual(
      expect.objectContaining({ [C.EXPR]: C.STRING_CONST, [C.VALUE]: '' }),
    );
  });
});
