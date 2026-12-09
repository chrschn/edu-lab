import { getPresetConfiguration } from '@edulab/platforms';
import type { CodegenProfile, ConfigurationModel } from '@edulab/protocol';
import { C } from '@edulab/protocol';
import { describe, expect, it } from 'vitest';
import type { NepoExpr, NepoProgram, NepoStmt } from '../index.js';
import { generatePythonSource, supportsNode } from '../index.js';

const meta = (blockId: string) => ({ blockId, blockType: 'test' });
const num = (value: number): NepoExpr => ({ kind: 'NumConst', meta: meta('n'), value });
const sensor = (sensorType: string, mode: string, port: string): NepoExpr => ({
  kind: 'SensorExpr',
  meta: meta('s'),
  sensorType,
  mode,
  port,
});
const show = (expr: NepoExpr): NepoStmt => ({
  kind: 'DisplayTextActionStmt',
  meta: meta('t'),
  mode: 'TEXT',
  text: expr,
});

const CODEGEN: CodegenProfile = {
  runtime: 'pybricks-ev3',
  features: ['volume', 'volume-reading', 'motor-stop-mode', 'motor-power', 'ev3-pictures'],
};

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
  return generatePythonSource(program, config, CODEGEN);
}

/** Puts a sensor of another type on the port. */
function setSensor(config: ConfigurationModel, port: string, componentType: string) {
  const component = config.components[port];
  if (!component) throw new Error(`No sensor on ${port}`);
  component.componentType = componentType;
}

/** The motor on the port, with the properties of the EV3 motor block. */
function setMotor(config: ConfigurationModel, port: string, properties: Record<string, string>) {
  const motor = Object.values(config.components).find((c) => c.connections.PORT === port);
  if (!motor) throw new Error(`No motor on ${port}`);
  Object.assign(motor.properties, properties);
}

describe('Pybricks Python generator for the EV3', () => {
  it('sets up only the brick, drive and sensors that the program uses', () => {
    const code = python([
      { kind: 'DriveActionStmt', meta: meta('d'), direction: 'FOREWARD', speed: num(30) },
      {
        kind: 'WaitStmt',
        meta: meta('w'),
        branches: [{ condition: sensor('TOUCH', 'PRESSED', '1'), statements: [] }],
      },
      { kind: 'StopDriveStmt', meta: meta('s') },
    ]);
    expect(code).toContain(
      [
        'from pybricks.hubs import EV3Brick',
        'from pybricks.ev3devices import Motor, TouchSensor',
        'from pybricks.parameters import Port',
        'from pybricks.robotics import DriveBase',
        'from pybricks.tools import wait',
        'import umath as math',
        'import urandom as random',
        '',
        'ev3 = EV3Brick()',
        'left_motor = Motor(Port.C)',
        'right_motor = Motor(Port.B)',
        'WHEEL_DIAMETER = 56',
        'TRACKWIDTH = 180',
        'drive_base = DriveBase(left_motor, right_motor, wheel_diameter=WHEEL_DIAMETER, axle_track=TRACKWIDTH)',
        'touch_sensor_1 = TouchSensor(Port.S1)',
      ].join('\n'),
    );
    expect(code).toContain('drive_base.drive(deg_sec_to_mm_sec(get_deg_sec_from_percent(30)), 0)');
    expect(code).toContain(
      '    while True:\n        if touch_sensor_1.pressed():\n            pass\n            break\n        wait(10)',
    );
    expect(code).toContain('drive_base.stop()');
    // Percent of the motor's own full speed.
    expect(code).toContain(
      'return int((motor or left_motor).control.limits()[0] * percent / 100.0)',
    );
    expect(code).not.toContain('GyroSensor');
    expect(code.trimEnd().endsWith('\nrun()')).toBe(true);
  });

  it('turns and stops motors as their configuration says', () => {
    const config = defaultConfig();
    setMotor(config, 'C', { MOTOR_REVERSE: 'ON' });
    setMotor(config, 'B', { MOTOR_REGULATION: 'FALSE' });
    const code = python(
      [
        { kind: 'MotorOnActionStmt', meta: meta('a'), port: 'C', speed: num(50) },
        {
          kind: 'MotorOnActionStmt',
          meta: meta('b'),
          port: 'C',
          speed: num(50),
          durationMode: 'ROTATIONS',
          durationValue: num(2),
        },
        { kind: 'MotorOnActionStmt', meta: meta('c'), port: 'B', speed: num(40) },
        { kind: 'MotorSetPowerActionStmt', meta: meta('d'), port: 'B', power: num(20) },
        show({ kind: 'MotorGetPowerExpr', meta: meta('e'), port: 'C' }),
        { kind: 'MotorStopActionStmt', meta: meta('f'), port: 'C', mode: 'NONFLOAT' },
        { kind: 'MotorStopActionStmt', meta: meta('g'), port: 'B', mode: 'FLOAT' },
      ],
      config,
    );
    expect(code).toContain('from pybricks.parameters import Port, Color, Direction');
    expect(code).toContain('motor_C = Motor(Port.C, Direction.COUNTERCLOCKWISE)');
    expect(code).toContain('motor_B = Motor(Port.B)');
    expect(code).toContain('motor_C.run(get_deg_sec_from_percent(50, motor_C))');
    expect(code).toContain('motor_C.run_angle(get_deg_sec_from_percent(50, motor_C), 360 * 2)');
    expect(code).toContain('motor_B.dc(40)');
    expect(code).toContain('motor_B.dc(20)');
    expect(code).toContain('(motor_C.speed() * 100.0 / motor_C.control.limits()[0])');
    expect(code).toContain('motor_C.brake()');
    expect(code).toContain('motor_B.stop()');
  });

  it('reads every sensor in the units of the simulation', () => {
    const config = defaultConfig();
    setSensor(config, '2', 'INFRARED');
    const code = python(
      [
        show(sensor('ULTRASONIC', 'DISTANCE', '4')),
        show(sensor('ULTRASONIC', 'PRESENCE', '4')),
        show(sensor('COLOR', 'COLOUR', '3')),
        show(sensor('COLOR', 'LIGHT', '3')),
        show(sensor('COLOR', 'AMBIENTLIGHT', '3')),
        show(sensor('COLOR', 'RGB', '3')),
        show(sensor('INFRARED', 'DISTANCE', '2')),
        show(sensor('INFRARED', 'PRESENCE', '2')),
        show(sensor('ENCODER', 'DEGREE', 'B')),
        show(sensor('ENCODER', 'ROTATION', 'B')),
        show(sensor('ENCODER', 'DISTANCE', 'B')),
        show(sensor('TIMER', 'VALUE', '1')),
        show(sensor('KEYS', 'PRESSED', 'ENTER')),
        show(sensor('KEYS', 'PRESSED', C.ANY)),
        { kind: 'SensorResetStmt', meta: meta('r'), sensorType: 'TIMER', port: '1' },
        { kind: 'SensorResetStmt', meta: meta('q'), sensorType: 'ENCODER', port: 'B' },
      ],
      config,
    );
    expect(code).toContain(
      'from pybricks.ev3devices import Motor, UltrasonicSensor, ColorSensor, InfraredSensor',
    );
    expect(code).toContain('from pybricks.parameters import Port, Color, Button');
    expect(code).toContain('from pybricks.tools import wait, StopWatch');
    for (const read of [
      '(ultrasonic_sensor_4.distance() / 10)',
      'ultrasonic_sensor_4.presence()',
      'read_colour(color_sensor_3)',
      'color_sensor_3.reflection()',
      'color_sensor_3.ambient()',
      '[min(int(v), 255) for v in color_sensor_3.rgb()]',
      'infrared_sensor_2.distance()',
      'ir_seek(infrared_sensor_2)',
      'motor_B.angle()',
      '(motor_B.angle() / 360.0)',
      'round(math.pi * 5.6 * motor_B.angle() / 360.0)',
      'timer_1.time()',
      '(Button.CENTER in ev3.buttons.pressed())',
      '(len(ev3.buttons.pressed()) > 0)',
      'timer_1.reset()',
      'motor_B.reset_angle(0)',
    ]) {
      expect(code).toContain(read);
    }
    expect(code).toContain('def ir_seek(sensor):');
    // Headings stay in degrees, as Pybricks gives them.
    expect(code).toContain('values += [0 if heading is None else heading, -128 if');
  });

  it('reads the buttons of the IR remote on a channel', () => {
    const config = defaultConfig();
    setSensor(config, '2', 'INFRARED');
    const remote: NepoExpr = {
      kind: 'SensorExpr',
      meta: meta('r'),
      sensorType: 'IRREMOTE',
      mode: 'LEFT_UP',
      port: '2',
      slot: '3',
    };
    const code = python([show(remote)], config);
    expect(code).toContain('from pybricks.ev3devices import InfraredSensor');
    expect(code).toContain('from pybricks.parameters import Port, Color, Button');
    expect(code).toContain('(Button.LEFT_UP in infrared_sensor_2.buttons(3))');
    expect(supportsNode('python', remote, CODEGEN)).toBe(true);
  });

  it('tells the colours apart as the EV3 colour sensor sees them', () => {
    const code = python([show(sensor('COLOR', 'COLOUR', '3'))], defaultConfig());
    expect(code).toContain('from pybricks.parameters import Port, Color');
    expect(code).toContain(
      'EV3_COLOURS = ((Color(0, 0, 0), Color.NONE), (Color(0, 0, 5), Color.BLACK),',
    );
    expect(code).toContain('color_sensor_3.detectable_colors([seen for seen, _ in EV3_COLOURS])');
    expect(code).toContain('def read_colour(sensor):');
    // Light alone needs no colours.
    const light = python([show(sensor('COLOR', 'LIGHT', '3'))], defaultConfig());
    expect(light).not.toContain('EV3_COLOURS');
  });

  it('reads the gyro and the NXT sound sensor', () => {
    const config = defaultConfig();
    setSensor(config, '1', 'SOUND');
    const code = python(
      [
        show(sensor('GYRO', 'ANGLE', '2')),
        show(sensor('GYRO', 'RATE', '2')),
        { kind: 'SensorResetStmt', meta: meta('r'), sensorType: 'GYRO', port: '2' },
        show(sensor('SOUND', 'SOUND', '1')),
      ],
      config,
    );
    expect(code).toContain('from pybricks.ev3devices import GyroSensor');
    expect(code).toContain('from pybricks.nxtdevices import SoundSensor');
    expect(code).toContain('gyro_sensor_2 = GyroSensor(Port.S2)');
    expect(code).toContain('gyro_sensor_2.angle()');
    expect(code).toContain('gyro_sensor_2.speed()');
    expect(code).toContain('gyro_sensor_2.reset_angle(0)');
    expect(code).toContain('sound_sensor_1.intensity()');
  });

  it('shows text, pictures and the brick light, and plays tones', () => {
    const code = python([
      {
        kind: 'DisplayTextActionStmt',
        meta: meta('t'),
        mode: 'TEXT',
        text: num(3),
        col: num(2),
        row: num(1),
      },
      { kind: 'ClearDisplayActionStmt', meta: meta('c') },
      { kind: 'ShowPictureActionStmt', meta: meta('p'), picture: 'EYESOPEN', x: num(0), y: num(0) },
      { kind: 'StatusLightActionStmt', meta: meta('l'), port: '_L', mode: 'ON', color: 'ORANGE' },
      {
        kind: 'StatusLightActionStmt',
        meta: meta('m'),
        port: '_L',
        mode: 'DOUBLE_FLASH',
        color: 'RED',
      },
      { kind: 'StatusLightActionStmt', meta: meta('n'), port: '_L', mode: 'RESET' },
      { kind: 'ToneActionStmt', meta: meta('o'), frequency: num(440), duration: num(200) },
      { kind: 'SetVolumeActionStmt', meta: meta('v'), volume: num(50) },
      show({ kind: 'GetVolumeExpr', meta: meta('g') }),
    ]);
    expect(code).toContain(
      'ev3.screen.draw_text(2 * 8, 1 * 16, str(3), background_color=Color.WHITE)',
    );
    expect(code).toContain('ev3.screen.clear()');
    expect(code).toMatch(/PICTURE_EYESOPEN = b'(\\x[0-9a-f]{2})+'/);
    expect(code).toContain('show_picture(PICTURE_EYESOPEN, 0, 0)');
    expect(code).toContain('ev3.light.on(Color.ORANGE)');
    expect(code).toContain('ev3.light.blink(Color.RED, [150, 150, 150, 550])');
    expect(code).toContain('ev3.light.off()');
    expect(code).toContain('ev3.speaker.beep(440, 200)');
    expect(code).toContain('ev3.speaker.volume(50)');
    expect(code).toContain('ev3.speaker.volume()');
  });

  it('draws the rows of black pixels of a picture', () => {
    const code = python([
      { kind: 'ShowPictureActionStmt', meta: meta('p'), picture: 'FLOWERS', x: num(0), y: num(0) },
    ]);
    const literal = /PICTURE_FLOWERS = b'([^']*)'/.exec(code)?.[1] ?? '';
    const bytes = [...literal.matchAll(/\\x([0-9a-f]{2})/g)].map(([, hex]) =>
      Number.parseInt(hex ?? '', 16),
    );
    expect(bytes.length % 3).toBe(0);
    for (let i = 0; i < bytes.length; i += 3) {
      const [y = 0, first = 0, last = 0] = bytes.slice(i, i + 3);
      expect(y).toBeLessThan(128);
      expect(first).toBeLessThanOrEqual(last);
      expect(last).toBeLessThan(178);
    }
  });

  it('reports what the EV3 with Pybricks cannot do', () => {
    const unsupported: Array<NepoExpr | NepoStmt> = [
      {
        kind: 'SayTextActionStmt',
        meta: meta('a'),
        text: { kind: 'StringConst', meta: meta('t'), value: 'hi' },
      },
      { kind: 'PlayFileActionStmt', meta: meta('b'), fileName: '1' },
      sensor('COMPASS', 'ANGLE', '1'),
      sensor('HT_COLOR', 'COLOUR', '1'),
      sensor('IRSEEKER', 'MODULATED', '1'),
      {
        kind: 'BluetoothSendStmt',
        meta: meta('c'),
        connection: num(0),
        message: { kind: 'StringConst', meta: meta('m'), value: 'x' },
      },
      { kind: 'ColorConst', meta: meta('d'), hexValue: '#ff00ff' },
    ] as Array<NepoExpr | NepoStmt>;
    for (const node of unsupported) {
      expect(supportsNode('python', node, CODEGEN), node.kind).toBe(false);
    }
    expect(supportsNode('python', sensor('SOUND', 'SOUND', '1'), CODEGEN)).toBe(true);
    expect(
      supportsNode('python', { kind: 'ColorConst', meta: meta('e'), hexValue: '#b30006' }, CODEGEN),
    ).toBe(true);
  });
});
