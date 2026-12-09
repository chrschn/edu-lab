import { getPresetConfiguration, getRequiredPlatformManifest } from '@edulab/platforms';
import type { ConfigurationModel } from '@edulab/protocol';
import { C } from '@edulab/protocol';
import { describe, expect, it } from 'vitest';
import type { NepoExpr, NepoProgram, NepoStmt } from '../index.js';
import {
  generatePythonSource,
  generateStackMachineBytecode,
  generateTargetSourceCode,
  migrateLegacyXml,
  parseBlocklyWorkspaceToAst,
  stackMachineRobotOnly,
  supportsNode,
  validateProgramAgainstConfiguration,
} from '../index.js';

const meta = (blockId: string) => ({ blockId, blockType: 'test' });
const num = (value: number): NepoExpr => ({ kind: 'NumConst', meta: meta('n'), value });
const sensor = (sensorType: string, mode: string, port: string): NepoExpr => ({
  kind: 'SensorExpr',
  meta: meta('s'),
  sensorType,
  mode,
  port,
});

const ev3dev = getRequiredPlatformManifest('ev3dev');

/** The EV3 default configuration: touch, gyro, colour and ultrasonic sensor, drive on C and B. */
function defaultConfig(): ConfigurationModel {
  return structuredClone(getPresetConfiguration('ev3dev').configuration);
}

function python(statements: NepoStmt[], config = defaultConfig()): string {
  const program: NepoProgram = {
    robot: 'ev3dev',
    startMeta: meta('start'),
    globalVariables: [],
    methods: [],
    mainStatements: statements,
  };
  return generatePythonSource(program, config, ev3dev.codegen);
}

describe('ev3dev Python generator', () => {
  it('generates a program for the roberta.ev3 runtime of the EV3', () => {
    const code = python([
      { kind: 'DriveActionStmt', meta: meta('d'), direction: 'FOREWARD', speed: num(30) },
      {
        kind: 'WaitStmt',
        meta: meta('w'),
        branches: [{ condition: sensor('TOUCH', 'PRESSED', '1'), statements: [] }],
      },
      { kind: 'StopDriveStmt', meta: meta('s') },
    ]);
    expect(code).toContain('from roberta.ev3 import Hal');
    expect(code).not.toContain('ev3dev2');
    // Only the hardware the program uses.
    expect(code).toContain(
      [
        "    'actors': {",
        "        'C': Hal.makeLargeMotor(ev3dev.OUTPUT_C, 'on', 'foreward'),",
        "        'B': Hal.makeLargeMotor(ev3dev.OUTPUT_B, 'on', 'foreward'),",
        '    },',
        "    'sensors': {",
        "        '1': Hal.makeTouchSensor(ev3dev.INPUT_1),",
        '    },',
      ].join('\n'),
    );
    expect(code).toContain(
      [
        'def _run():',
        "    hal.regulatedDrive('C', 'B', False, 'foreward', 30)",
        '    while True:',
        "        if hal.isPressed('1'):",
        '            pass',
        '            break',
        '        hal.waitFor(15)',
        "    hal.stopMotors('C', 'B')",
      ].join('\n'),
    );
    expect(code).toContain("if __name__ == '__main__':\n    _main()\n");
  });

  it('shows text at its column and row, on the brick and in the simulation', () => {
    const show: NepoStmt = {
      kind: 'DisplayTextActionStmt',
      meta: meta('d'),
      mode: 'TEXT',
      text: { kind: 'StringConst', meta: meta('t'), value: 'Hi' },
      col: num(2),
      row: num(3),
    };
    expect(python([show])).toContain('hal.drawText("Hi", 2, 3)');
    const program: NepoProgram = {
      robot: 'ev3dev',
      startMeta: meta('start'),
      globalVariables: [],
      methods: [],
      mainStatements: [show],
    };
    const ops = generateStackMachineBytecode(program).ops;
    const at = ops.findIndex((op) => op.opc === C.SHOW_TEXT_ACTION);
    expect(ops[at]?.[C.POSITION]).toBe(true);
    expect(ops.slice(at - 2, at).map((op) => op[C.VALUE])).toEqual([2, 3]);
  });

  it('makes each motor as configured', () => {
    const config = defaultConfig();
    config.components.A = {
      id: 'A',
      name: 'A',
      componentType: 'MOTOR',
      isBuiltin: false,
      connections: { PORT: 'A' },
      properties: { MOTOR_TYPE: 'MEDIUM', MOTOR_REGULATION: 'FALSE', MOTOR_REVERSE: 'ON' },
    };
    const code = python(
      [
        { kind: 'MotorOnActionStmt', meta: meta('m'), port: 'A', speed: num(50) },
        {
          kind: 'MotorOnActionStmt',
          meta: meta('m'),
          port: 'B',
          speed: num(50),
          durationMode: 'DEGREE',
          durationValue: num(90),
        },
        { kind: 'MotorStopActionStmt', meta: meta('m'), port: 'A', mode: 'NONFLOAT' },
      ],
      config,
    );
    expect(code).toContain("'A': Hal.makeMediumMotor(ev3dev.OUTPUT_A, 'off', 'backward'),");
    expect(code).toContain("hal.turnOnUnregulatedMotor('A', 50)");
    expect(code).toContain("hal.rotateRegulatedMotor('B', 50, 'degree', 90)");
    expect(code).toContain("hal.stopMotor('A', 'nonfloat')");
  });

  it('compares colours by the names the colour sensor returns', () => {
    const code = python([
      {
        kind: 'IfStmt',
        meta: meta('i'),
        branches: [
          {
            condition: {
              kind: 'BinaryExpr',
              meta: meta('b'),
              op: 'EQ',
              left: sensor('COLOR', 'COLOUR', '3'),
              right: { kind: 'ColorConst', meta: meta('c'), hexValue: '#b30006' },
            },
            statements: [{ kind: 'ClearDisplayActionStmt', meta: meta('c') }],
          },
        ],
        elseStatements: [],
      },
    ]);
    expect(code).toContain("if (hal.getColorSensorColour('3') == 'red'):");
    expect(code).toContain("'3': Hal.makeColorSensor(ev3dev.INPUT_3),");
  });

  it('reports what the EV3 cannot do', () => {
    const picture: NepoStmt = {
      kind: 'DisplayImageActionStmt',
      meta: meta('p'),
      mode: 'IMAGE',
      image: { kind: 'ImageConst', meta: meta('i'), grid: [] },
    };
    expect(supportsNode('python', picture, ev3dev.codegen)).toBe(false);
    expect(supportsNode('python', sensor('TEMPERATURE', 'VALUE', '1'), ev3dev.codegen)).toBe(false);
    expect(
      supportsNode(
        'python',
        { kind: 'ColorConst', meta: meta('c'), hexValue: '#ff00ff' },
        ev3dev.codegen,
      ),
    ).toBe(false);
    expect(python([picture])).not.toContain('display.');
  });

  it('reads legacy generic sensor blocks', () => {
    const ast = parseBlocklyWorkspaceToAst(
      {
        blocks: {
          languageVersion: 0,
          blocks: [
            {
              type: 'robControls_start',
              id: 'start',
              next: {
                block: {
                  type: 'robActions_display_text',
                  id: 't',
                  inputs: {
                    OUT: {
                      block: {
                        type: 'robSensors_getSample',
                        id: 's',
                        fields: { SENSORTYPE: 'COLOUR_COLOUR', SENSORPORT: '3' },
                      },
                    },
                  },
                },
              },
            },
          ],
        },
      },
      'ev3dev',
    );
    expect(generatePythonSource(ast, defaultConfig(), ev3dev.codegen)).toContain(
      "hal.drawText(str(hal.getColorSensorColour('3')), 0, 0)",
    );
  });

  it('reads and sets the power of motors and reads the volume, from legacy programs', () => {
    const { programWorkspace } = migrateLegacyXml(
      `<block_set xmlns="http://de.fhg.iais.roberta.blockly" robottype="ev3dev">
        <instance x="0" y="0">
          <block type="robControls_start" id="start"><field name="DEBUG">FALSE</field></block>
          <block type="robActions_motor_setPower" id="set">
            <field name="MOTORPORT">B</field>
            <value name="POWER">
              <block type="robActions_play_getVolume" id="volume"/>
            </value>
          </block>
          <block type="robActions_display_text" id="show">
            <value name="OUT">
              <block type="robActions_motor_getPower" id="get"><field name="MOTORPORT">A</field></block>
            </value>
          </block>
        </instance>
      </block_set>`,
      'ev3dev',
    );
    const ast = parseBlocklyWorkspaceToAst(programWorkspace);
    const config = defaultConfig();
    config.components.A = {
      id: 'A',
      name: 'A',
      componentType: 'MOTOR',
      isBuiltin: false,
      connections: { PORT: 'A' },
      properties: { MOTOR_TYPE: 'MEDIUM', MOTOR_REGULATION: 'FALSE' },
    };
    expect(validateProgramAgainstConfiguration(ast, config, ev3dev).diagnostics).toEqual([]);

    const code = generatePythonSource(ast, config, ev3dev.codegen);
    expect(code).toContain("'A': Hal.makeMediumMotor(ev3dev.OUTPUT_A, 'off', 'foreward'),");
    expect(code).toContain("hal.setRegulatedMotorSpeed('B', hal.getVolume())");
    expect(code).toContain("hal.drawText(str(hal.getUnregulatedMotorSpeed('A')), 0, 0)");

    const lejos = getRequiredPlatformManifest('ev3lejosv1');
    const java = generateTargetSourceCode(ast, config, lejos);
    expect(java).toContain('hal.setRegulatedMotorSpeed(ActorPort.B, hal.getVolume());');
    expect(java).toContain('hal.getUnregulatedMotorSpeed(ActorPort.A)');
  });

  it('reports motor power blocks for an unconfigured motor and on other robots', () => {
    const setPower: NepoStmt = {
      kind: 'MotorSetPowerActionStmt',
      meta: meta('p'),
      port: 'D',
      power: num(30),
    };
    const program: NepoProgram = {
      robot: 'ev3dev',
      startMeta: meta('start'),
      globalVariables: [],
      methods: [],
      mainStatements: [setPower],
    };
    const { diagnostics } = validateProgramAgainstConfiguration(program, defaultConfig(), ev3dev);
    expect(diagnostics.map((d) => [d.code, d.blockId])).toEqual([
      ['MISSING_CONFIG_COMPONENT', 'p'],
    ]);
    const mbot2 = getRequiredPlatformManifest('mbot2').codegen;
    expect(supportsNode('python', setPower, mbot2)).toBe(false);
    expect(supportsNode('python', { kind: 'GetVolumeExpr', meta: meta('v') }, mbot2)).toBe(true);
  });

  it('speaks in the UI language until the program sets another one', () => {
    const say: NepoStmt = {
      kind: 'SayTextActionStmt',
      meta: meta('say'),
      text: { kind: 'StringConst', meta: meta('t'), value: 'Hallo' },
    };
    const program: NepoProgram = {
      robot: 'ev3dev',
      startMeta: meta('start'),
      globalVariables: [],
      methods: [],
      mainStatements: [
        say,
        { kind: 'SetLanguageActionStmt', meta: meta('l'), language: 'PORTUGUESE' },
        say,
      ],
    };
    const config = defaultConfig();
    const code = generateTargetSourceCode(program, config, ev3dev, { locale: 'de' });
    expect(code).toContain('hal = Hal(_brickConfiguration)\nhal.setLanguage("de")\n');
    expect(code).toContain('    hal.setLanguage("pt-pt")\n    hal.sayText("Hallo")');
    // Languages the robot can't speak fall back to English.
    expect(generateTargetSourceCode(program, config, ev3dev, { locale: 'ja' })).toContain(
      'hal.setLanguage("en")',
    );
    const java = generateTargetSourceCode(
      program,
      config,
      getRequiredPlatformManifest('ev3lejosv1'),
      { locale: 'fr' },
    );
    expect(java).toContain('public void run() throws Exception {\n        hal.setLanguage("fr");');
    expect(java).toContain('hal.setLanguage("pt-pt");');

    // Without speech, the language isn't set.
    expect(python([])).not.toContain('setLanguage');
  });

  it('tells the simulation the voice of the language', () => {
    const { ops } = generateStackMachineBytecode({
      robot: 'ev3dev',
      startMeta: meta('start'),
      globalVariables: [],
      methods: [],
      mainStatements: [{ kind: 'SetLanguageActionStmt', meta: meta('l'), language: 'PORTUGUESE' }],
    });
    expect(ops[0]).toMatchObject({ opc: C.SET_LANGUAGE_ACTION, [C.LANGUAGE]: 'pt-pt' });
  });

  it('reads the language of legacy setLanguage blocks', () => {
    const block = (language: string) =>
      parseBlocklyWorkspaceToAst({
        blocks: {
          languageVersion: 0,
          blocks: [
            {
              type: 'robControls_start',
              id: 'start',
              next: {
                block: { type: 'robActions_setLanguage', id: 'l', fields: { LANGUAGE: language } },
              },
            },
          ],
        },
      }).mainStatements[0];
    expect(block('DANISH')).toMatchObject({ kind: 'SetLanguageActionStmt', language: 'DANISH' });
    // A language of the NAO.
    expect(block('JAPANESE')).toMatchObject({ language: 'ENGLISH' });
  });

  it('switches other power consumers on and off unregulated', () => {
    const config = defaultConfig();
    config.components.D = {
      id: 'D',
      name: 'D',
      componentType: 'MOTOR',
      isBuiltin: false,
      connections: { PORT: 'D' },
      properties: { MOTOR_TYPE: 'OTHER', MOTOR_REGULATION: 'TRUE', MOTOR_REVERSE: 'ON' },
    };
    const code = python(
      [
        { kind: 'MotorOnActionStmt', meta: meta('m'), port: 'D', speed: num(100) },
        { kind: 'MotorStopActionStmt', meta: meta('s'), port: 'D' },
      ],
      config,
    );
    expect(code).toContain("'D': Hal.makeOtherConsumer(ev3dev.OUTPUT_D, 'off', 'foreward'),");
    expect(code).toContain("hal.turnOnUnregulatedMotor('D', 100)");
  });

  it('reads the HiTechnic colour sensor and IR seeker', () => {
    const config = defaultConfig();
    for (const [port, type] of [
      ['1', 'HT_COLOR'],
      ['2', 'IRSEEKER'],
    ] as const) {
      config.components[port] = {
        id: port,
        name: port,
        componentType: type,
        isBuiltin: false,
        connections: { PORT: port },
        properties: {},
      };
    }
    const show = (value: NepoExpr): NepoStmt => ({
      kind: 'DisplayTextActionStmt',
      meta: meta('d'),
      mode: 'TEXT',
      text: value,
    });
    const code = python(
      [
        show(sensor('HT_COLOR', 'COLOUR', '1')),
        show(sensor('HT_COLOR', 'AMBIENTLIGHT', '1')),
        show(sensor('HT_COLOR', 'RGB', '1')),
        show(sensor('IRSEEKER', 'MODULATED', '2')),
        show(sensor('IRSEEKER', 'UNMODULATED', '2')),
      ],
      config,
    );
    expect(code).toContain("'1': Hal.makeHTColorSensorV2(ev3dev.INPUT_1),");
    expect(code).toContain("'2': Hal.makeIRSeekerSensor(ev3dev.INPUT_2),");
    expect(code).toContain("hal.getHiTecColorSensorV2Colour('1')");
    expect(code).toContain("hal.getHiTecColorSensorV2Ambient('1')");
    expect(code).toContain("hal.getHiTecColorSensorV2Rgb('1')");
    expect(code).toContain("hal.getHiTecIRSeekerSensorValue('2', 'AC')");
    expect(code).toContain("hal.getHiTecIRSeekerSensorValue('2', 'DC')");
    expect(supportsNode('python', sensor('IRSEEKER', 'MODULATED', '2'), ev3dev.codegen)).toBe(true);
    const lejos = getRequiredPlatformManifest('ev3lejosv1').codegen;
    expect(supportsNode('java', sensor('IRSEEKER', 'MODULATED', '2'), lejos)).toBe(false);
    // The simulation has a HiTechnic colour sensor, but no infrared ball for the IR seeker.
    expect(stackMachineRobotOnly(sensor('HT_COLOR', 'RGB', '1'))).toBeUndefined();
    expect(stackMachineRobotOnly(sensor('IRSEEKER', 'MODULATED', '2'))).toBe('irseeker');
  });

  it('reads beacon headings in degrees', () => {
    const config = defaultConfig();
    config.components['4'] = {
      id: '4',
      name: '4',
      componentType: 'INFRARED',
      isBuiltin: false,
      connections: { PORT: '4' },
      properties: {},
    };
    const code = python(
      [
        {
          kind: 'DisplayTextActionStmt',
          meta: meta('d'),
          mode: 'TEXT',
          text: sensor('INFRARED', 'PRESENCE', '4'),
        },
      ],
      config,
    );
    expect(code).toContain(
      "[v * 3 if i % 2 == 0 else v for i, v in enumerate(hal.getInfraredSensorSeek('4'))]",
    );
  });

  it('reads the buttons of the IR remote by the codes of its mode', () => {
    const config = defaultConfig();
    config.components['4'] = {
      id: '4',
      name: '4',
      componentType: 'INFRARED',
      isBuiltin: false,
      connections: { PORT: '4' },
      properties: {},
    };
    const remote = (mode: string, slot: string): NepoExpr => ({
      kind: 'SensorExpr',
      meta: meta(mode),
      sensorType: 'IRREMOTE',
      mode,
      port: '4',
      slot,
    });
    const code = python(
      [
        {
          kind: 'DisplayTextActionStmt',
          meta: meta('d'),
          mode: 'TEXT',
          text: remote('RIGHT_DOWN', '2'),
        },
        {
          kind: 'DisplayTextActionStmt',
          meta: meta('e'),
          mode: 'TEXT',
          text: remote('BEACON', '1'),
        },
      ],
      config,
    );
    expect(code).toContain("'4': Hal.makeInfraredSensor(ev3dev.INPUT_4),");
    expect(code).toContain('def ir_remote(port, channel, codes):');
    expect(code).toContain("ir_remote('4', 2, (4, 6, 8, 11))");
    expect(code).toContain("ir_remote('4', 1, (9,))");
    // Programs without the remote don't get the helper.
    expect(python([], config)).not.toContain('def ir_remote');
  });

  it('reads the IR remote block on ev3dev and in the simulation, but not with leJOS', () => {
    const config = defaultConfig();
    config.components['4'] = {
      id: '4',
      name: '4',
      componentType: 'INFRARED',
      isBuiltin: false,
      connections: { PORT: '4' },
      properties: {},
    };
    const ast = parseBlocklyWorkspaceToAst({
      blocks: {
        languageVersion: 0,
        blocks: [
          {
            type: 'robControls_start',
            id: 'start',
            next: {
              block: {
                type: 'robActions_display_text',
                id: 't',
                inputs: {
                  OUT: {
                    block: {
                      type: 'robSensors_irremote_getSample',
                      id: 'r',
                      fields: { MODE: 'LEFT_DOWN', SLOT: '2', SENSORPORT: '4' },
                    },
                  },
                },
              },
            },
          },
        ],
      },
    });
    expect(ast.mainStatements[0]).toMatchObject({
      text: { kind: 'SensorExpr', sensorType: 'IRREMOTE', mode: 'LEFT_DOWN', port: '4', slot: '2' },
    });
    expect(validateProgramAgainstConfiguration(ast, config, ev3dev).diagnostics).toEqual([]);
    const lejos = getRequiredPlatformManifest('ev3lejosv1');
    expect(
      validateProgramAgainstConfiguration(ast, config, lejos).diagnostics.map((d) => [
        d.code,
        d.blockId,
      ]),
    ).toContainEqual(['UNSUPPORTED_ON_ROBOT', 'r']);
    expect(generateStackMachineBytecode(ast).ops).toContainEqual(
      expect.objectContaining({ sensorType: 'irremote', sensorMode: 'left_down', slot: '2' }),
    );
  });

  it('reads legacy HiTechnic sensor blocks', () => {
    const ast = parseBlocklyWorkspaceToAst({
      blocks: {
        languageVersion: 0,
        blocks: [
          {
            type: 'robControls_start',
            id: 'start',
            next: {
              block: {
                type: 'robActions_display_text',
                id: 't',
                inputs: {
                  OUT: {
                    block: {
                      type: 'robSensors_htcolour_getSample',
                      id: 's',
                      fields: { MODE: 'LIGHT', SENSORPORT: '3' },
                    },
                  },
                },
              },
            },
          },
        ],
      },
    });
    expect(ast.mainStatements[0]).toMatchObject({
      text: { kind: 'SensorExpr', sensorType: 'HT_COLOR', mode: 'LIGHT', port: '3' },
    });
  });

  it('shows the predefined pictures of the EV3 display, also from legacy programs', () => {
    const { programWorkspace } = migrateLegacyXml(
      `<block_set xmlns="http://de.fhg.iais.roberta.blockly" robottype="ev3dev">
        <instance x="0" y="0">
          <block type="robControls_start" id="start"><field name="DEBUG">FALSE</field></block>
          <block type="robActions_display_picture_new" id="p">
            <field name="PICTURE">EYESOPEN</field>
          </block>
          <block type="robActions_display_picture" id="q">
            <field name="PICTURE">TACHO</field>
            <value name="X"><block type="math_number" id="x"><field name="NUM">10</field></block></value>
            <value name="Y"><block type="math_number" id="y"><field name="NUM">20</field></block></value>
          </block>
        </instance>
      </block_set>`,
      'ev3dev',
    );
    expect(programWorkspace.blocks.blocks[0]?.next?.block?.type).toBe('robActions_display_picture');
    const ast = parseBlocklyWorkspaceToAst(programWorkspace);
    const { diagnostics } = validateProgramAgainstConfiguration(ast, defaultConfig(), ev3dev);
    expect(diagnostics).toEqual([]);
    expect(generateStackMachineBytecode(ast).ops.filter((op) => op.picture)).toEqual([
      { opc: 'ShowPictureAction', picture: 'EYESOPEN', BLOCK_ID: 'p' },
      { opc: 'ShowPictureAction', picture: 'TACHO', BLOCK_ID: 'q' },
    ]);
    const code = generatePythonSource(ast, defaultConfig(), ev3dev.codegen);
    expect(code).toContain("hal.drawPicture(predefinedImages['EYESOPEN'], 0, 0)");
    expect(code).toContain("hal.drawPicture(predefinedImages['TACHO'], 10, 20)");
    // Only the shown pictures, each 128 rows of 23 bytes.
    const images = /^predefinedImages = \{\n((?: {4}'\w+': u'[^']*',\n)*)\}$/m.exec(code)?.[1];
    expect(images?.match(/'(\w+)':/g)).toEqual(["'EYESOPEN':", "'TACHO':"]);
    expect(images?.split('\n')[0]?.match(/\\x[0-9a-f]{2}/g)).toHaveLength(23 * 128);
  });

  it('connects and sends messages over Bluetooth, as legacy programs do', () => {
    const variable = (name: string, type: string) =>
      `<block type="variables_get"><mutation datatype="${type}"></mutation><field name="VAR">${name}</field></block>`;
    const show = (value: string, id: string) =>
      `<block type="robActions_display_text" id="${id}"><value name="OUT">${value}</value></block>`;
    const { programWorkspace } = migrateLegacyXml(
      `<block_set xmlns="http://de.fhg.iais.roberta.blockly" robottype="ev3dev">
        <instance x="0" y="0">
          <block type="robControls_start" id="start">
            <mutation declare="true"></mutation>
            <field name="DEBUG">FALSE</field>
            <statement name="ST">
              <block type="robGlobalVariables_declare" id="v1">
                <mutation next="true" declaration_type="String"></mutation>
                <field name="VAR">name</field>
                <field name="TYPE">String</field>
                <value name="VALUE"><block type="text"><field name="TEXT">ev3</field></block></value>
              </block>
              <block type="robGlobalVariables_declare" id="v2">
                <mutation next="false" declaration_type="Connection"></mutation>
                <field name="VAR">connection</field>
                <field name="TYPE">Connection</field>
                <value name="VALUE"><block type="logic_null"></block></value>
              </block>
            </statement>
          </block>
          ${show(`<block type="robCommunication_startConnection" id="c"><value name="ADDRESS">${variable('name', 'String')}</value></block>`, 's1')}
          <block type="robCommunication_sendBlock" id="send">
            <mutation datatype="String"></mutation>
            <field name="TYPE">String</field>
            <field name="PROTOCOL">BLUETOOTH</field>
            <field name="CHANNEL">-1</field>
            <value name="sendData">${variable('name', 'String')}</value>
            <value name="CONNECTION">${variable('connection', 'Connection')}</value>
          </block>
          ${show(`<block type="robCommunication_receiveBlock" id="r"><mutation datatype="String"></mutation><field name="TYPE">String</field><field name="PROTOCOL">BLUETOOTH</field><field name="CHANNEL">-1</field><value name="CONNECTION">${variable('connection', 'Connection')}</value></block>`, 's2')}
          ${show('<block type="robCommunication_waitForConnection" id="w"></block>', 's3')}
          ${show(`<block type="robCommunication_checkConnection" id="k"><value name="CONNECTION">${variable('connection', 'Connection')}</value></block>`, 's4')}
        </instance>
      </block_set>`,
      'ev3dev',
    );
    const ast = parseBlocklyWorkspaceToAst(programWorkspace);
    expect(ast.globalVariables.map((v) => v.varType)).toEqual(['STRING', 'CONNECTION']);
    const { diagnostics } = validateProgramAgainstConfiguration(ast, defaultConfig(), ev3dev);
    expect(diagnostics.filter((d) => d.code !== 'ROBOT_ONLY')).toEqual([]);

    const code = generatePythonSource(ast, defaultConfig(), ev3dev.codegen);
    expect(code).toContain('___connection = None');
    expect(code).toContain('hal.drawText(str(hal.establishConnectionTo(str(___name))), 0, 0)');
    expect(code).toContain('hal.sendMessage(___connection, str(___name))');
    expect(code).toContain('hal.drawText(str(hal.readMessage(___connection)), 0, 0)');
    expect(code).toContain('hal.drawText(str(hal.waitForConnection()), 0, 0)');
    expect(code).toContain('hal.drawText(str(_isConnected(___connection)), 0, 0)');
    expect(code).toContain('def _isConnected(connection):');
    // The simulation has no other robots to connect to, so it only stands in for these blocks.
    expect(
      diagnostics.filter((d) => d.code === 'ROBOT_ONLY').map((d) => [d.blockId, d.severity]),
    ).toEqual([
      ['c', 'info'],
      ['send', 'info'],
      ['r', 'info'],
      ['w', 'info'],
      ['k', 'info'],
    ]);
    const lejos = getRequiredPlatformManifest('ev3lejosv1');
    const send = ast.mainStatements.find((stmt) => stmt.kind === 'BluetoothSendStmt');
    if (!send) throw new Error('No send block');
    expect(supportsNode('python', send, ev3dev.codegen)).toBe(true);
    expect(supportsNode('java', send, lejos.codegen)).toBe(false);
  });
});
