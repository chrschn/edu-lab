import * as fs from 'node:fs';
import * as path from 'node:path';
import { getRequiredPlatformManifest } from '@edulab/platforms';
import type { ConfigurationModel } from '@edulab/protocol';
import { describe, expect, it } from 'vitest';
import { forEachNode } from '../ast/children.js';
import type { NepoExpr, NepoProgram, NepoStmt } from '../index.js';
import {
  generatePythonSource,
  migrateLegacyXml,
  parseBlocklyWorkspaceToAst,
  supportsNode,
} from '../index.js';

const META = { blockId: 'b', blockType: 'test' };

const FIXTURES = path.join(import.meta.dirname, 'fixtures/legacy_programs/spike_pybricks');

interface LegacyProject {
  program: NepoProgram;
  configuration: ConfigurationModel;
}

/** A legacy SPIKE program of the Open Roberta Lab's cross-compiler tests, with its configuration. */
function legacyProject(name: string): LegacyProject {
  const xml = fs.readFileSync(path.join(FIXTURES, `${name}.xml`), 'utf8');
  const { programWorkspace, configuration } = migrateLegacyXml(xml, 'spikePybricks');
  return { program: parseBlocklyWorkspaceToAst(programWorkspace), configuration };
}

function legacyProgram(name: string): NepoProgram {
  return legacyProject(name).program;
}

function statements<K extends NepoStmt['kind']>(
  program: NepoProgram,
  kind: K,
): Array<Extract<NepoStmt, { kind: K }>> {
  const found: Array<Extract<NepoStmt, { kind: K }>> = [];
  const isKind = (node: NepoExpr | NepoStmt): node is Extract<NepoStmt, { kind: K }> =>
    node.kind === kind;
  forEachNode(program, (node) => {
    if (isKind(node)) found.push(node);
  });
  return found;
}

/** The program's Pybricks code, for its own configuration. */
function python(name: string): string {
  const { program, configuration } = legacyProject(name);
  return generatePythonSource(
    program,
    configuration,
    getRequiredPlatformManifest('spikePybricks').codegen,
    { matrix: getRequiredPlatformManifest('spikePybricks').robotView?.matrix },
  );
}

describe('legacy SPIKE programs', () => {
  it.each(fs.readdirSync(FIXTURES).map((file) => file.replace('.xml', '')))(
    'have no unknown blocks: %s',
    (name) => {
      const unknown: string[] = [];
      forEachNode(legacyProgram(name), (node) => {
        if (node.kind === 'UnknownStmt' || node.kind === 'UnknownExpr') {
          unknown.push(node.meta.blockType);
        }
      });
      expect(unknown).toEqual([]);
    },
  );

  it('keep the regulation, direction and stop mode of driving', () => {
    const program = legacyProgram('action_drive');
    const drives = statements(program, 'DriveActionStmt');
    expect(drives.some((d) => d.direction === 'FOREWARD' && d.regulated === true)).toBe(true);
    expect(drives.some((d) => d.direction === 'BACKWARD' && d.distance !== undefined)).toBe(true);
    expect(statements(program, 'StopDriveStmt').map((s) => s.mode)).toEqual(
      expect.arrayContaining(['FLOAT', 'NONFLOAT']),
    );
    const code = python('action_drive');
    expect(code).toContain('    drive_base.stop()');
    expect(code).toContain('    drive_base.drive(0, 0)');
    expect(code).toContain('diff_drive((10), (30), True)');
  });

  it('keep motor units, regulation and stop modes', () => {
    const code = python('action_move');
    expect(code).toMatch(/motor_A\.run_angle\(get_deg_sec_from_percent\(30\), 360 \* \d+\)/);
    expect(code).toMatch(/motor_A\.run_angle\(get_deg_sec_from_percent\(30\), \d+\)/);
    expect(code).toContain('motor_A.dc(');
    expect(code).toContain('motor_A.run(get_deg_sec_from_percent(');
    expect(code).toContain('motor_A.brake()');
  });

  it('show images and turn on the hub light in the palette colours', () => {
    const display = python('action_display');
    expect(display).toContain('hub.display.icon(Matrix([[');
    expect(display).toContain('show_animation(list(___item))');
    const light = python('action_light');
    expect(light).toContain('hub_light_on(Color.MAGENTA)');
    expect(light).toContain('hub.light.off()');
  });

  it('read gestures, the gyro axes, encoder rotations and the touch force', () => {
    expect(python('sensor_gesture')).toContain('(hub.imu.up() == Side.TOP)');
    expect(python('sensor_gyro')).toContain('hub.imu.tilt()[0]');
    const sensor = python('sensor');
    expect(sensor).toContain('int(min(touch_sensor_F.force() * 10.0, 100.0))');
    expect(sensor).toContain('.angle() / 360.0)');
  });
});

describe('legacy SPIKE programs for the LEGO firmware', () => {
  /** The program's code for the LEGO firmware, for its own configuration. */
  function lego(name: string): string {
    const { program, configuration } = legacyProject(name);
    return generatePythonSource(
      program,
      configuration,
      getRequiredPlatformManifest('spike').codegen,
      { matrix: getRequiredPlatformManifest('spike').robotView?.matrix },
    );
  }

  it('drive with the motor pair of the drive', () => {
    const code = lego('action_drive');
    expect(code).toContain('LEFT_MOTOR = port.A\nRIGHT_MOTOR = port.B');
    expect(code).toContain('motor_pair.pair(motor_pair.PAIR_1, LEFT_MOTOR, RIGHT_MOTOR)');
    expect(code).toContain('    await drive_straight(10, 30)');
    expect(code).toContain('    motor_pair.move(motor_pair.PAIR_1, 0, velocity=velocity(30))');
    expect(code).toContain('    await turn(20, 30)');
    expect(code).toContain('    motor_pair.stop(motor_pair.PAIR_1, stop=motor.BRAKE)');
    expect(code).toContain(
      '    motor_pair.move_tank(motor_pair.PAIR_1, velocity(10), velocity(30))',
    );
  });

  it('stop their motors at the end, but only those they use', () => {
    expect(lego('action_drive')).toMatch(
      /try:\n {4}runloop\.run\(main\(\)\)\nfinally:\n {4}stop_motors\(port\.A, port\.B\)\n$/,
    );
    expect(lego('action_display')).toMatch(/\nrunloop\.run\(main\(\)\)\n$/);
  });

  it('import only the modules they use', () => {
    expect(lego('action_display')).toMatch(
      /^import math\nimport random\nimport runloop\nfrom hub import light_matrix\n\n/,
    );
    expect(lego('action_sounds')).toContain('from hub import light_matrix, sound\n');
  });

  it('read the sensors and gestures as the LEGO firmware names them', () => {
    const code = lego('sensor');
    expect(code).toContain('(color_sensor.rgbi(port.C)[0] / 10.24)');
    expect(code).toContain('force_sensor.force(port.F)');
    const gestures = lego('sensor_gesture');
    expect(gestures).toContain('(motion_sensor.up_face() == motion_sensor.RIGHT)');
    expect(gestures).toContain('(motion_sensor.gesture() == motion_sensor.SHAKEN)');
    expect(lego('sensor_gyro')).toContain('(-motion_sensor.tilt_angles()[1] / 10)');
  });

  it('show images and turn on the status light', () => {
    expect(lego('action_display')).toContain('light_matrix.show([100, 0, 0, 0, 100, ');
    expect(lego('action_light')).toContain('set_status_light(color.MAGENTA)');
    expect(lego('action_sounds')).toMatch(/await sound\.beep\(\d+, \d+\)/);
  });

  it('await the functions of the user', () => {
    const call: NepoExpr = {
      kind: 'MethodCallExpr',
      meta: META,
      name: 'f',
      args: [],
      returnType: 'NUMBER',
    };
    const program: NepoProgram = {
      robot: 'spike',
      startMeta: META,
      globalVariables: [],
      methods: [{ name: 'f', meta: META, parameters: [], statements: [], returnType: 'NUMBER' }],
      mainStatements: [
        { kind: 'MethodCallVoidStmt', meta: META, name: 'f', args: [] },
        { kind: 'ToneActionStmt', meta: META, frequency: call, duration: call },
      ],
    };
    const { codegen, presetConfigurations } = getRequiredPlatformManifest('spike');
    const code = generatePythonSource(program, presetConfigurations[0].configuration, codegen);
    expect(code).toContain('async def ____f():');
    expect(code).toContain('    (await ____f())\n');
    expect(code).toContain('await beep((await ____f()), (await ____f()))');
  });

  it('avoid waits that the firmware never ends', () => {
    const num = (value: number): NepoExpr => ({ kind: 'NumConst', meta: META, value });
    const { codegen, presetConfigurations } = getRequiredPlatformManifest('spike');
    const code = generatePythonSource(
      {
        robot: 'spike',
        startMeta: META,
        globalVariables: [],
        methods: [],
        mainStatements: [
          { kind: 'WaitTimeStmt', meta: META, durationMs: num(500) },
          { kind: 'WaitTimeStmt', meta: META, durationMs: num(0) },
          { kind: 'ToneActionStmt', meta: META, frequency: num(440), duration: num(5) },
          {
            kind: 'DisplayTextActionStmt',
            meta: META,
            mode: 'TEXT',
            text: { kind: 'StringConst', meta: META, value: '' },
          },
        ],
      },
      presetConfigurations[0].configuration,
      codegen,
    );
    expect(code).toContain(
      [
        '    await runloop.sleep_ms(500)',
        '    await wait(0)',
        '    await beep(440, 5)',
        '    await show_text(str(""))',
      ].join('\n'),
    );
  });

  it('cannot read the ambient light', () => {
    const { targetLanguage, codegen } = getRequiredPlatformManifest('spike');
    const supports = (mode: string) =>
      supportsNode(
        targetLanguage,
        { kind: 'SensorExpr', meta: META, sensorType: 'COLOR', mode, port: 'C' },
        codegen,
      );
    expect(supports('LIGHT')).toBe(true);
    expect(supports('AMBIENTLIGHT')).toBe(false);
  });
});
