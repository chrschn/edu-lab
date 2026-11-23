import { getRequiredPlatformManifest } from '@edulab/platforms';
import type { RobotId } from '@edulab/protocol';
import { C } from '@edulab/protocol';
import { describe, expect, it } from 'vitest';
import type { NepoProgram } from '../index.js';
import {
  blocksRobotRun,
  blocksSimulationRun,
  checkProgramTypes,
  filterToolboxPlacements,
  generateCppSource,
  generatePythonSource,
  generateStackMachineBytecode,
  migrateLegacyXml,
  parseBlocklyWorkspaceToAst,
  validateProgramAgainstConfiguration,
} from '../index.js';

const num = (id: string, value: number) =>
  `<block type="math_number" id="${id}"><field name="NUM">${value}</field></block>`;

/** A legacy send block, as the legacy lab saved it. */
const send = (id: string, type: string, power: number, value: string) =>
  `<block type="mbedCommunication_sendBlock" id="${id}"><mutation datatype="${type}"></mutation>` +
  `<field name="TYPE">${type}</field><field name="POWER">${power}</field>` +
  `<value name="sendData">${value}</value></block>`;

/** A legacy statement that shows the message received as `type`. */
const showReceived = (id: string, type: string) =>
  `<block type="robActions_display_text" id="show${id}"><field name="TYPE">TEXT</field>` +
  `<value name="OUT"><block type="mbedCommunication_receiveBlock" id="${id}">` +
  `<mutation datatype="${type}"></mutation><field name="TYPE">${type}</field></block></value></block>`;

/** Sends a number, a boolean and a text, sets the channel and shows messages; legacy XML lists them. */
const RADIO_STATEMENTS = [
  send('sendN', 'Number', 3, num('n', 5)),
  send(
    'sendB',
    'Boolean',
    0,
    '<block type="logic_boolean" id="b"><field name="BOOL">TRUE</field></block>',
  ),
  send('sendS', 'String', 7, '<block type="text" id="s"><field name="TEXT">hi</field></block>'),
  `<block type="mbedCommunication_setChannel" id="channel"><value name="CONNECTION">${num('c', 7)}</value></block>`,
  showReceived('recvN', 'Number'),
  showReceived('recvS', 'String'),
].join('');

/** The radio program, migrated from legacy XML and parsed for `robot`. */
function radioProgram(robot: RobotId): NepoProgram {
  const xml =
    '<export xmlns="http://de.fhg.iais.roberta.blockly"><program>' +
    `<block_set xmlns="http://de.fhg.iais.roberta.blockly" robottype="${robot}" xmlversion="3.1">` +
    '<instance x="0" y="0"><block type="robControls_start" id="start" deletable="false">' +
    '<mutation declare="false"></mutation><field name="DEBUG">FALSE</field></block>' +
    `${RADIO_STATEMENTS}</instance></block_set></program></export>`;
  return parseBlocklyWorkspaceToAst(migrateLegacyXml(xml, robot).programWorkspace, robot);
}

const standardConfig = (robot: RobotId) =>
  getRequiredPlatformManifest(robot).presetConfigurations[0].configuration;

/** The codes of the program's diagnostics on the block `blockId`. */
function diagnosticCodes(robot: RobotId, blockId: string): string[] {
  const manifest = getRequiredPlatformManifest(robot);
  return validateProgramAgainstConfiguration(radioProgram(robot), standardConfig(robot), manifest)
    .diagnostics.filter((d) => d.blockId === blockId)
    .map((d) => d.code);
}

describe('Calliope radio messages', () => {
  it('parses the type, power and channel of legacy programs', () => {
    const [sendN, sendB, sendS, channel] = radioProgram('calliope2017NoBlue').mainStatements;
    expect(sendN).toMatchObject({ kind: 'RadioSendStmt', dataType: 'NUMBER', power: 3 });
    expect(sendB).toMatchObject({ kind: 'RadioSendStmt', dataType: 'BOOLEAN', power: 0 });
    expect(sendS).toMatchObject({ kind: 'RadioSendStmt', dataType: 'STRING', power: 7 });
    expect(channel).toMatchObject({ kind: 'RadioSetChannelStmt', channel: { value: 7 } });
  });

  it('generates C++ for the Calliope mini 1.0 to 2.0', () => {
    const cpp = generateCppSource(
      radioProgram('calliope2017NoBlue'),
      standardConfig('calliope2017NoBlue'),
      getRequiredPlatformManifest('calliope2017NoBlue').codegen,
    );
    expect(cpp).toContain(
      [
        '    _uBit.init();',
        '    _uBit.radio.enable();',
        '    _uBit.radio.setTransmitPower(3);',
        '    _uBit.radio.datagram.send(ManagedString((int)(5)));',
        '    _uBit.radio.setTransmitPower(0);',
        '    _uBit.radio.datagram.send(ManagedString((int)(true)));',
        '    _uBit.radio.setTransmitPower(7);',
        '    _uBit.radio.datagram.send(ManagedString((ManagedString("hi"))));',
        '    _uBit.radio.setGroup(7);',
      ].join('\n'),
    );
    expect(cpp).toContain('atoi((char*)_uBit.radio.datagram.recv().getBytes())');
    expect(cpp).toContain('ManagedString(_uBit.radio.datagram.recv())');
  });

  it('generates MicroPython for the Calliope mini V3', () => {
    const python = generatePythonSource(
      radioProgram('calliopev3'),
      standardConfig('calliopev3'),
      getRequiredPlatformManifest('calliopev3').codegen,
    );
    expect(python).toContain('import radio\n');
    expect(python).toContain('def _receiveMessage(type):');
    expect(python).toContain('radio.on()\n');
    expect(python).toContain(
      [
        'radio.config(power=3)',
        'radio.send(str(5))',
        'radio.config(power=0)',
        'radio.send(str(True))',
        'radio.config(power=7)',
        'radio.send(str("hi"))',
        'radio.config(group=7)',
      ].join('\n'),
    );
    expect(python).toContain('_receiveMessage("NUMBER")');
    expect(python).toContain('_receiveMessage("STRING")');
  });

  it('leaves the radio off in programs without radio blocks', () => {
    const empty: NepoProgram = { ...radioProgram('calliopev3'), mainStatements: [] };
    const codegen = getRequiredPlatformManifest('calliopev3').codegen;
    expect(generatePythonSource(empty, standardConfig('calliopev3'), codegen)).not.toContain(
      'radio',
    );
  });

  it('offers the radio blocks on all Calliope boards but the Bluetooth one', () => {
    const offered = (robot: RobotId) =>
      filterToolboxPlacements(getRequiredPlatformManifest(robot), standardConfig(robot), 'expert')
        .map((p) => p.blockType)
        .filter((type) => type.startsWith('mbedCommunication_'));
    const all = [
      'mbedCommunication_sendBlock',
      'mbedCommunication_receiveBlock',
      'mbedCommunication_setChannel',
    ];
    expect(offered('calliope2017NoBlue')).toEqual(all);
    expect(offered('calliope2016')).toEqual(all);
    expect(offered('calliopev3')).toEqual(all);
    expect(offered('calliope2017')).toEqual([]);
    expect(
      filterToolboxPlacements(
        getRequiredPlatformManifest('calliopev3'),
        standardConfig('calliopev3'),
        'beginner',
      ).some((p) => p.blockType.startsWith('mbedCommunication_')),
    ).toBe(false);
  });

  it('reports the radio blocks on the Bluetooth board', () => {
    expect(diagnosticCodes('calliope2017', 'sendN')).toEqual(['UNSUPPORTED_ON_ROBOT']);
    expect(diagnosticCodes('calliope2017', 'recvN')).toEqual(['UNSUPPORTED_ON_ROBOT']);
    expect(diagnosticCodes('calliope2017NoBlue', 'sendN')).toEqual(['ROBOT_ONLY']);
  });

  it('simulates the radio blocks, but marks them as working on the robot only', () => {
    const manifest = getRequiredPlatformManifest('calliopev3');
    const { diagnostics } = validateProgramAgainstConfiguration(
      radioProgram('calliopev3'),
      standardConfig('calliopev3'),
      manifest,
    );
    expect(diagnostics.filter(blocksSimulationRun)).toEqual([]);
    expect(diagnostics.filter(blocksRobotRun)).toEqual([]);
    expect(diagnostics.map((d) => [d.blockId, d.severity, d.code, d.messageI18nKey])).toEqual([
      ['sendN', 'info', 'ROBOT_ONLY', 'VALIDATION_ROBOT_ONLY_RADIO'],
      ['sendB', 'info', 'ROBOT_ONLY', 'VALIDATION_ROBOT_ONLY_RADIO'],
      ['sendS', 'info', 'ROBOT_ONLY', 'VALIDATION_ROBOT_ONLY_RADIO'],
      ['channel', 'info', 'ROBOT_ONLY', 'VALIDATION_ROBOT_ONLY_RADIO'],
      ['recvN', 'info', 'ROBOT_ONLY', 'VALIDATION_ROBOT_ONLY_RADIO'],
      ['recvS', 'info', 'ROBOT_ONLY', 'VALIDATION_ROBOT_ONLY_RADIO'],
    ]);
  });

  it('receives nothing in the simulation', () => {
    const { ops } = generateStackMachineBytecode(
      radioProgram('calliopev3'),
      standardConfig('calliopev3'),
    );
    const received = (blockId: string) =>
      ops.filter((op) => op[C.BLOCK_ID] === blockId).map((op) => [op[C.EXPR], op[C.VALUE]]);
    expect(received('recvN')).toEqual([[C.NUM_CONST, 0]]);
    expect(received('recvS')).toEqual([[C.STRING_CONST, '']]);
    // Sending and setting the channel do nothing.
    expect(ops.some((op) => op[C.BLOCK_ID] === 'sendN' || op[C.BLOCK_ID] === 'channel')).toBe(
      false,
    );
  });

  it('checks the message against the type of the block', () => {
    const program = radioProgram('calliopev3');
    const [sendN] = program.mainStatements;
    if (sendN?.kind !== 'RadioSendStmt') throw new Error('expected a send block');
    const mismatched: NepoProgram = {
      ...program,
      mainStatements: [{ ...sendN, dataType: 'STRING' }],
    };
    expect(checkProgramTypes(program)).toEqual([]);
    expect(checkProgramTypes(mismatched)).toEqual([
      { blockId: 'n', expected: 'STRING', actual: 'NUMBER' },
    ]);
  });
});

/** A program that shows the signal strength, saved by the legacy lab with `blockType`. */
function rssiProgram(robot: RobotId, blockType = 'robSensors_rssi_getSample'): NepoProgram {
  const xml =
    '<export xmlns="http://de.fhg.iais.roberta.blockly"><program>' +
    `<block_set xmlns="http://de.fhg.iais.roberta.blockly" robottype="${robot}" xmlversion="3.1">` +
    '<instance x="0" y="0"><block type="robControls_start" id="start" deletable="false">' +
    '<mutation declare="false"></mutation><field name="DEBUG">FALSE</field></block>' +
    '<block type="robActions_display_text" id="show"><field name="TYPE">TEXT</field>' +
    `<value name="OUT"><block type="${blockType}" id="rssi"><mutation mode="VALUE"></mutation>` +
    '<field name="MODE">VALUE</field><field name="SENSORPORT"></field><field name="SLOT"></field>' +
    '</block></value></block></instance></block_set></program></export>';
  return parseBlocklyWorkspaceToAst(migrateLegacyXml(xml, robot).programWorkspace, robot);
}

describe('Calliope radio signal strength', () => {
  it('parses the legacy blocks', () => {
    for (const blockType of ['robSensors_rssi_getSample', 'mbedSensors_getRssi']) {
      const [show] = rssiProgram('calliopev3', blockType).mainStatements;
      expect(show).toMatchObject({ text: { kind: 'RadioRssiExpr', meta: { blockId: 'rssi' } } });
    }
    expect(checkProgramTypes(rssiProgram('calliopev3'))).toEqual([]);
  });

  it('generates C++ for the Calliope mini 1.0 to 2.0', () => {
    const cpp = generateCppSource(
      rssiProgram('calliope2017NoBlue'),
      standardConfig('calliope2017NoBlue'),
      getRequiredPlatformManifest('calliope2017NoBlue').codegen,
    );
    expect(cpp).toContain('    _uBit.radio.enable();');
    expect(cpp).toContain('_uBit.radio.getRSSI()');
  });

  it('generates MicroPython that keeps the strength of the last message', () => {
    const codegen = getRequiredPlatformManifest('calliopev3').codegen;
    const python = generatePythonSource(
      rssiProgram('calliopev3'),
      standardConfig('calliopev3'),
      codegen,
    );
    expect(python).toContain('import radio\n');
    expect(python).toContain('radio.on()\n\n_rssi = 0\n');
    expect(python).toContain('_rssi');
    // Without the signal strength block, only the receive helper sets it.
    const received = generatePythonSource(
      radioProgram('calliopev3'),
      standardConfig('calliopev3'),
      codegen,
    );
    expect(received).toContain('    global _rssi\n');
    expect(received).not.toContain('_rssi = 0');
  });

  it('is offered with the radio blocks', () => {
    const offered = (robot: RobotId) =>
      filterToolboxPlacements(getRequiredPlatformManifest(robot), standardConfig(robot), 'expert')
        .filter((p) => p.blockType === 'robSensors_rssi_getSample')
        .map((p) => p.category);
    expect(offered('calliopev3')).toEqual(['SENSORS']);
    expect(offered('calliope2016')).toEqual(['SENSORS']);
    expect(offered('calliope2017')).toEqual([]);
  });

  it('is reported on the Bluetooth board and is 0 in the simulation', () => {
    const codes = (robot: RobotId) =>
      validateProgramAgainstConfiguration(
        rssiProgram(robot),
        standardConfig(robot),
        getRequiredPlatformManifest(robot),
      )
        .diagnostics.filter((d) => d.blockId === 'rssi')
        .map((d) => d.code);
    expect(codes('calliope2017')).toEqual(['UNSUPPORTED_ON_ROBOT']);
    expect(codes('calliopev3')).toEqual(['ROBOT_ONLY']);
    const { ops } = generateStackMachineBytecode(
      rssiProgram('calliopev3'),
      standardConfig('calliopev3'),
    );
    expect(
      ops.filter((op) => op[C.BLOCK_ID] === 'rssi').map((op) => [op[C.EXPR], op[C.VALUE]]),
    ).toEqual([[C.NUM_CONST, 0]]);
  });
});
