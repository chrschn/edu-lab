import { getPresetConfiguration, getRequiredPlatformManifest } from '@edulab/platforms';
import type { ConfigurationModel } from '@edulab/protocol';
import { describe, expect, it } from 'vitest';
import type { NepoExpr, NepoProgram, NepoStmt } from '../index.js';
import { generatePythonSource, parseBlocklyWorkspaceToAst, supportsNode } from '../index.js';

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
});
