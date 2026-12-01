import { getPresetConfiguration, getRequiredPlatformManifest } from '@edulab/platforms';
import type { ConfigurationModel } from '@edulab/protocol';
import { describe, expect, it } from 'vitest';
import type { NepoExpr, NepoProgram, NepoStmt } from '../index.js';
import { generatePythonSource, supportsNode } from '../index.js';

const meta = (blockId: string) => ({ blockId, blockType: 'test' });
const num = (value: number): NepoExpr => ({ kind: 'NumConst', meta: meta('n'), value });
const sensor = (sensorType: string, mode: string, port: string, slot?: string): NepoExpr => ({
  kind: 'SensorExpr',
  meta: meta('s'),
  sensorType,
  mode,
  port,
  slot,
});
const show = (expr: NepoExpr): NepoStmt => ({
  kind: 'DisplayTextActionStmt',
  meta: meta('t'),
  mode: 'TEXT',
  text: expr,
});

const spike = getRequiredPlatformManifest('spikePybricks');

/** The SPIKE default: motors A and B with a drive, colour on C, ultrasonic on D, touch on F. */
function defaultConfig(): ConfigurationModel {
  return structuredClone(getPresetConfiguration('spikePybricks').configuration);
}

function python(statements: NepoStmt[], config = defaultConfig()): string {
  const program: NepoProgram = {
    robot: 'spikePybricks',
    startMeta: meta('start'),
    globalVariables: [],
    methods: [],
    mainStatements: statements,
  };
  return generatePythonSource(program, config, spike.codegen, { matrix: spike.robotView?.matrix });
}

describe('Pybricks Python generator', () => {
  it('drives with a drive base of the configured motors and size', () => {
    const code = python([
      {
        kind: 'DriveActionStmt',
        meta: meta('d'),
        direction: 'BACKWARD',
        speed: num(30),
        distance: num(10),
      },
      { kind: 'DriveActionStmt', meta: meta('d2'), direction: 'FOREWARD', speed: num(30) },
      {
        kind: 'TurnActionStmt',
        meta: meta('t'),
        direction: 'LEFT',
        speed: num(30),
        angle: num(90),
      },
      {
        kind: 'CurveActionStmt',
        meta: meta('c'),
        direction: 'FOREWARD',
        speedLeft: num(10),
        speedRight: num(30),
        regulated: false,
      },
      { kind: 'StopDriveStmt', meta: meta('s'), mode: 'NONFLOAT' },
    ]);
    expect(code).toMatch(
      /^from pybricks\.hubs import PrimeHub\nfrom pybricks\.pupdevices import Motor\nfrom pybricks\.parameters import Port, Direction\nfrom pybricks\.robotics import DriveBase\nfrom pybricks\.tools import Matrix, wait\nimport umath as math\nimport urandom as random\n/,
    );
    expect(code).toContain(
      [
        'hub = PrimeHub()',
        'left_motor = Motor(Port.A, Direction.COUNTERCLOCKWISE)',
        'right_motor = Motor(Port.B)',
        'WHEEL_DIAMETER = 56',
        'TRACKWIDTH = 115',
        'drive_base = DriveBase(left_motor, right_motor, wheel_diameter=WHEEL_DIAMETER, axle_track=TRACKWIDTH)',
      ].join('\n'),
    );
    expect(code).toContain(
      [
        'def run():',
        '    drive_straight(30, -10)',
        '    drive_base.drive(deg_sec_to_mm_sec(get_deg_sec_from_percent(30)), 0)',
        '    turn_for(30, 90, -1)',
        '    diff_drive((10), (30), False)',
        '    drive_base.drive(0, 0)',
      ].join('\n'),
    );
    // Helpers come before they are needed at run time, each once, with what they call.
    for (const helper of ['drive_straight', 'turn_for', 'diff_drive', 'circle_circumference']) {
      expect(code.split(`def ${helper}(`)).toHaveLength(2);
    }
    expect(code).not.toContain('def tank_drive_dist(');
    expect(code).toMatch(
      /\ndef main\(\):\n {4}try:\n {8}run\(\)\n[\s\S]*\n {8}raise\n\nmain\(\)\n$/,
    );
  });

  it('names motors and sensors by their ports, so names that differ from the port work', () => {
    const config = defaultConfig();
    // The colour sensor is called `left`, on port C.
    config.components.left = { ...config.components.C, name: 'left' };
    delete config.components.C;
    const code = python(
      [
        show(sensor('COLOR', 'COLOUR', 'left')),
        show(sensor('COLOR', 'REDCHANNEL', 'left')),
        show(sensor('ULTRASONIC', 'DISTANCE', 'D')),
        show(sensor('TOUCH', 'FORCE', 'F')),
        show(sensor('ENCODER', 'ROTATIONS', 'A')),
        { kind: 'SensorResetStmt', meta: meta('r'), sensorType: 'ENCODER', port: 'A' },
        {
          kind: 'MotorOnActionStmt',
          meta: meta('m'),
          port: 'A',
          speed: num(50),
          durationMode: 'ROTATIONS',
          durationValue: num(2),
        },
        { kind: 'MotorStopActionStmt', meta: meta('ms'), port: 'A', mode: 'NONFLOAT' },
      ],
      config,
    );
    expect(code).toContain(
      'from pybricks.pupdevices import Motor, ForceSensor, UltrasonicSensor, ColorSensor',
    );
    expect(code).toContain('motor_A = Motor(Port.A)');
    expect(code).toContain(
      'color_sensor_C = ColorSensor(Port.C)\ncolor_sensor_C.detectable_colors(',
    );
    expect(code).toContain('Color.MAGENTA = Color(315, 50, 15)');
    expect(code).toContain(
      [
        '    display_text(str(get_color(color_sensor_C)))',
        '    display_text(str(int(hsv2rgb(color_sensor_C.hsv())[0] / 2.55)))',
        '    display_text(str(get_dist(ultrasonic_sensor_D)))',
        '    display_text(str(int(min(touch_sensor_F.force() * 10.0, 100.0))))',
        '    display_text(str((motor_A.angle() / 360.0)))',
        '    motor_A.reset_angle(0)',
        '    motor_A.run_angle(get_deg_sec_from_percent(50), 360 * 2)',
        '    motor_A.brake()',
      ].join('\n'),
    );
  });

  it('makes a drive motor used on its own the same object as the drive', () => {
    const code = python([
      { kind: 'StopDriveStmt', meta: meta('s') },
      { kind: 'MotorOnActionStmt', meta: meta('m'), port: 'B', speed: num(20), regulated: false },
    ]);
    expect(code).toContain('motor_B = right_motor');
    expect(code).toContain('    drive_base.stop()\n    motor_B.dc(20)');
  });

  it('reads the hub: buttons, gyro, gestures and timers', () => {
    const code = python([
      show({ ...sensor('KEYS', 'PRESSED', 'L') }),
      show(sensor('GYRO', 'ANGLE', '_G', 'X')),
      show(sensor('GYRO', 'ANGLE', '_G', 'Z')),
      show(sensor('GESTURE', 'LEFT', '_G')),
      show(sensor('GESTURE', 'SHAKE', '_G')),
      show(sensor('TIMER', 'VALUE', '1')),
      { kind: 'SensorResetStmt', meta: meta('r'), sensorType: 'TIMER', port: '1' },
    ]);
    expect(code).toContain('from pybricks.parameters import Button, Side');
    expect(code).toContain('from pybricks.tools import Matrix, wait, StopWatch');
    expect(code).toContain('timer_1 = StopWatch()\n_gesture_watch = StopWatch()');
    expect(code).toContain('hub.imu.reset_heading(0)');
    expect(code).toContain(
      [
        '    display_text(str((Button.LEFT in hub.buttons.pressed())))',
        '    display_text(str(hub.imu.tilt()[0]))',
        '    display_text(str(int(hub.imu.heading() % 180 if abs(hub.imu.heading() % 360) < 180 else -abs(hub.imu.heading() % 360 - 360))))',
        '    display_text(str((hub.imu.up() == Side.RIGHT)))',
        '    display_text(str(is_shaken()))',
        '    display_text(str(timer_1.time()))',
        '    timer_1.reset()',
      ].join('\n'),
    );
    expect(code).toContain('def is_tapped(threshold=5000):');
  });

  it('shows images, animations and the hub light in Pybricks colours', () => {
    const heart: NepoExpr = {
      kind: 'ImageConst',
      meta: meta('i'),
      grid: [
        [0, 9, 0, 9, 0],
        [9, 9, 9, 9, 9],
        [9, 9, 9, 9, 9],
        [0, 9, 9, 9, 0],
        [0, 0, 4, 0, 0],
      ],
    };
    const code = python([
      { kind: 'DisplayImageActionStmt', meta: meta('d'), mode: 'IMAGE', image: heart },
      {
        kind: 'DisplayImageActionStmt',
        meta: meta('a'),
        mode: 'ANIMATION',
        image: {
          kind: 'ListCreateExpr',
          meta: meta('l'),
          itemType: 'IMAGE',
          items: [heart, heart],
        },
      },
      { kind: 'ClearDisplayActionStmt', meta: meta('c') },
      {
        kind: 'LedOnActionStmt',
        meta: meta('led'),
        port: '_R',
        color: { kind: 'ColorConst', meta: meta('col'), hexValue: '#fa010c' },
      },
      { kind: 'LedOffActionStmt', meta: meta('off'), port: '_R' },
      { kind: 'ToneActionStmt', meta: meta('tone'), frequency: num(440), duration: num(500) },
    ]);
    const matrix =
      'Matrix([[0, 100, 0, 100, 0], [100, 100, 100, 100, 100], [100, 100, 100, 100, 100], [0, 100, 100, 100, 0], [0, 0, 44, 0, 0]])';
    expect(code).toContain(
      [
        `    hub.display.icon(${matrix})`,
        `    show_animation(list([${matrix}, ${matrix}]))`,
        '    hub.display.off()',
        '    hub_light_on(Color.RED)',
        '    hub.light.off()',
        '    hub.speaker.beep(440, 500)',
      ].join('\n'),
    );
    expect(code).toContain('hub.speaker.volume(15)');
  });

  it('computes logarithms without log10, which umath lacks', () => {
    const code = python([
      show({ kind: 'MathSingleExpr', meta: meta('m'), func: 'LOG10', arg: num(100) }),
    ]);
    expect(code).toContain('(math.log(100) / math.log(10))');
  });

  it('reports what the hub cannot do', () => {
    const codegen = spike.codegen;
    expect(supportsNode('python', sensor('INFRARED', 'DISTANCE', 'D'), codegen)).toBe(false);
    expect(supportsNode('python', sensor('GESTURE', 'TAPPED', '_G'), codegen)).toBe(true);
    const motorForDistance: NepoStmt = {
      kind: 'MotorOnActionStmt',
      meta: meta('m'),
      port: 'A',
      speed: num(30),
      durationMode: 'DISTANCE',
      durationValue: num(10),
    };
    expect(supportsNode('python', motorForDistance, codegen)).toBe(false);
    const colour = (hexValue: string): NepoExpr => ({
      kind: 'ColorConst',
      meta: meta('c'),
      hexValue,
    });
    expect(supportsNode('python', colour('#0ba845'), codegen)).toBe(true);
    expect(supportsNode('python', colour('#123456'), codegen)).toBe(false);
  });
});
