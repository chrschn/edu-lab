import * as fs from 'node:fs';
import * as path from 'node:path';
import { getRequiredPlatformManifest } from '@edulab/platforms';
import type { ConfigurationModel } from '@edulab/protocol';
import { describe, expect, it } from 'vitest';
import { forEachNode } from '../ast/children.js';
import type { NepoExpr, NepoProgram, NepoStmt } from '../index.js';
import { generatePythonSource, migrateLegacyXml, parseBlocklyWorkspaceToAst } from '../index.js';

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
    );
  }

  it('drive with the motor pair of the drive', () => {
    const code = lego('action_drive');
    expect(code).toContain("diff_drive = spike.MotorPair('A', 'B')");
    expect(code).toContain("diff_drive.set_motor_rotation(5.6 * math.pi, 'cm')");
    expect(code).toContain("    diff_drive.move(10, 'cm', 0, int(30))");
    expect(code).toContain('    diff_drive.start(0, int(30))');
    expect(code).toContain(
      "    diff_drive.move(20 * math.pi / 360 * TRACKWIDTH, 'cm', 100, int(30))",
    );
    expect(code).toContain("    diff_drive.set_stop_action('brake')\n    diff_drive.stop()");
    expect(code).toContain('    diff_drive.start_tank(int(10), int(30))');
  });

  it('read the sensors and gestures as the LEGO firmware names them', () => {
    const code = lego('sensor');
    expect(code).toContain("color_sensor_C = spike.ColorSensor('C')");
    expect(code).toContain('(color_sensor_C.get_red() / 10.24)');
    expect(code).toContain('touch_sensor_F.get_force_percentage()');
    const gestures = lego('sensor_gesture');
    expect(gestures).toContain("(hub.motion_sensor.get_orientation() == 'rightside')");
    expect(gestures).toContain("(hub.motion_sensor.get_gesture() == 'shaken')");
    expect(lego('sensor_gyro')).toContain('hub.motion_sensor.get_pitch_angle()');
  });

  it('show images and turn on the status light', () => {
    const display = lego('action_display');
    expect(display).toContain('import hub as _hub');
    expect(display).toContain("display.show([Image('90009:00000:00900:00000:90009')])");
    expect(lego('action_light')).toContain("set_status_light('pink')");
    expect(lego('action_sounds')).toMatch(/hub\.speaker\.beep\(\d+, [\d.]+\)/);
  });
});
