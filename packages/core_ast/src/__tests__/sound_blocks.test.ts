import { getRequiredPlatformManifest } from '@edulab/platforms';
import type { RobotId } from '@edulab/protocol';
import { C } from '@edulab/protocol';
import { describe, expect, it } from 'vitest';
import type { NepoExpr, NepoProgram, NepoStmt } from '../index.js';
import {
  generateAsebaSource,
  generateCppSource,
  generatePythonSource,
  generateStackMachineBytecode,
  migrateLegacyXml,
  parseBlocklyWorkspaceToAst,
  stackMachineRobotOnly,
  supportsNode,
} from '../index.js';

const meta = (blockId: string) => ({ blockId, blockType: 'test' });
const num = (value: number): NepoExpr => ({ kind: 'NumConst', meta: meta('n'), value });

const TONE: NepoStmt = {
  kind: 'ToneActionStmt',
  meta: meta('tone'),
  frequency: num(300),
  duration: num(100),
};
const NOTE: NepoStmt = {
  kind: 'PlayNoteActionStmt',
  meta: meta('note'),
  frequency: 261.626,
  duration: 500,
};
const speaker = (on: boolean): NepoStmt => ({
  kind: 'SpeakerSwitchActionStmt',
  meta: meta('speaker'),
  on,
});
const play = (fileName: string): NepoStmt => ({
  kind: 'PlayFileActionStmt',
  meta: meta('play'),
  fileName,
});

const program = (robot: RobotId, mainStatements: NepoStmt[]): NepoProgram => ({
  robot,
  startMeta: meta('start'),
  globalVariables: [],
  methods: [],
  mainStatements,
});

function source(robot: RobotId, ...statements: NepoStmt[]): string {
  const { codegen, presetConfigurations, targetLanguage } = getRequiredPlatformManifest(robot);
  const config = presetConfigurations[0].configuration;
  const ast = program(robot, statements);
  switch (targetLanguage) {
    case 'cpp':
      return generateCppSource(ast, config, codegen);
    case 'aseba':
      return generateAsebaSource(ast, config);
    default:
      return generatePythonSource(ast, config, codegen);
  }
}

function supports(robot: RobotId, node: NepoStmt | NepoExpr): boolean {
  const { codegen, targetLanguage } = getRequiredPlatformManifest(robot);
  return supportsNode(targetLanguage, node, codegen);
}

describe('tones', () => {
  it('are generated for each robot', () => {
    expect(source('microbitv2', TONE)).toContain('music.pitch(int(300), int(100))');
    expect(source('joycar', TONE, NOTE)).toContain('music.pitch(int(300), int(100), pin16)');
    expect(source('joycar', NOTE)).toContain('music.pitch(262, 500, pin16)');
    expect(source('mbot2', TONE)).toContain('cyberpi.audio.play_tone(int(300), 100 * 0.001)');
    expect(source('mbot2', NOTE)).toContain('cyberpi.audio.play_tone(int(262), 500 * 0.001)');
    expect(source('mbot', TONE)).toContain('_meBuzzer.tone(8, 300, 100);');
    expect(source('mbot', NOTE)).toContain('MeBuzzer _meBuzzer;');
    expect(source('botnroll', NOTE)).toContain('tone(9, 261.626, 500); delay(500);');
    expect(source('calliope2017', NOTE)).toContain('_uBit.soundmotor.soundOn(261.626);');
    expect(source('thymio', NOTE)).toContain('call sound.freq(261, 500 / 16)');
  });

  it('wait on the Edison', () => {
    const code = source('edisonv2', TONE, NOTE);
    expect(code).toContain('Ed.PlayTone(8000000/300, 100)');
    expect(code).toContain('Ed.PlayTone(4000000/261, 500)');
    expect(code).toContain('Ed.TimeWait(500, Ed.TIME_MILLISECONDS)');
  });

  it('use the configured buzzer of an Arduino', () => {
    const { codegen } = getRequiredPlatformManifest('uno');
    const buzzer = {
      id: 'b',
      name: 'B2',
      componentType: 'BUZZER',
      isBuiltin: false,
      connections: { PORT: '5' },
      properties: {},
    };
    const config = { robot: 'uno' as const, components: { B2: buzzer } };
    const code = generateCppSource(program('uno', [TONE]), config, codegen);
    expect(code).toContain('int _buzzer_B2 = 5;');
    expect(code).toContain('tone(_buzzer_B2, 300, 100); delay(100);');
  });

  it('are reported on robots without a sound output', () => {
    for (const robot of ['txt4', 'robotino', 'bob3'] as const) {
      expect(supports(robot, TONE)).toBe(false);
      expect(supports(robot, NOTE)).toBe(false);
    }
  });
});

describe('sound files and the speaker', () => {
  it('are only supported where the robot has the sound', () => {
    expect(supports('ev3dev', play('4'))).toBe(true);
    expect(supports('ev3dev', play('5'))).toBe(false);
    expect(supports('thymio', play('7'))).toBe(true);
    expect(supports('txt4', play('01_Airplane'))).toBe(true);
    expect(supports('microbit', play('NYAN'))).toBe(true);
    expect(supports('microbit', play('GIGGLE'))).toBe(false);
    expect(supports('calliopev3', play('GIGGLE'))).toBe(true);
    expect(supports('mbot2', play('0'))).toBe(false);
  });

  it('generate the calls of the robot', () => {
    expect(source('thymio', play('7'))).toContain('call sound.system(7)');
    expect(source('calliopev3', play('YAWN'))).toContain('audio.play(Sound.YAWN)');
    expect(source('microbitv2', speaker(true))).toContain('speaker.on()');
    expect(source('calliopev3', speaker(false))).toContain('speaker.off()');
    expect(supports('microbit', speaker(true))).toBe(false);
    expect(supports('calliope2017', speaker(true))).toBe(false);
  });

  it('compile to the bytecode of the simulation', () => {
    const { ops } = generateStackMachineBytecode(
      program('calliopev3', [speaker(false), play('YAWN')]),
    );
    expect(ops[0]).toMatchObject({ opc: C.SPEAKER_SWITCH_ACTION, [C.VALUE]: false });
    expect(ops[1]).toMatchObject({ opc: C.PLAY_FILE_ACTION, [C.FILE]: 'YAWN' });
  });

  it('are only played by the robot if the simulation has no recording', () => {
    expect(stackMachineRobotOnly(play('01_Airplane'))).toBe('sound-file');
    expect(stackMachineRobotOnly(play('NYAN'))).toBeUndefined();
    expect(stackMachineRobotOnly(play('0'))).toBeUndefined();
  });
});

describe('legacy sound blocks', () => {
  function migrated(robot: RobotId, block: string): NepoStmt {
    const xml =
      '<export xmlns="http://de.fhg.iais.roberta.blockly"><program>' +
      `<block_set xmlns="http://de.fhg.iais.roberta.blockly" robottype="${robot}" xmlversion="3.1">` +
      `<instance x="0" y="0"><block type="robControls_start" id="start"></block>${block}` +
      '</instance></block_set></program></export>';
    return parseBlocklyWorkspaceToAst(migrateLegacyXml(xml, robot).programWorkspace)
      .mainStatements[0];
  }
  const file = (type: string, name: string) =>
    `<block type="${type}" id="b"><field name="ACTORPORT">_B</field><field name="FILE">${name}</field></block>`;

  it.each([
    ['microbitv2', 'actions_play_file', 'NYAN'],
    ['microbit', 'actions_play_file_port', 'ODE'],
    ['calliopev3', 'actions_play_expression', 'HELLO'],
    ['txt4', 'actions_play_file_txt4', '03_Bell'],
    ['ev3dev', 'robActions_play_file', '2'],
  ] as const)('of %s: %s', (robot, type, name) => {
    const stmt = migrated(robot, file(type, name));
    expect(stmt).toMatchObject({ kind: 'PlayFileActionStmt', fileName: name });
    expect(supports(robot, stmt)).toBe(true);
  });

  it('turn the speaker on and off', () => {
    const toggle = (mode: string) =>
      migrated(
        'microbitv2',
        `<block type="actions_sound_toggle" id="b"><field name="MODE">${mode}</field></block>`,
      );
    expect(toggle('ON')).toMatchObject({ kind: 'SpeakerSwitchActionStmt', on: true });
    expect(toggle('OFF')).toMatchObject({ kind: 'SpeakerSwitchActionStmt', on: false });
  });
});
