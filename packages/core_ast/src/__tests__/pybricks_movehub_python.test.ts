import { blockSpecs } from '@edulab/blocks';
import type {
  CodegenFeature,
  CodegenProfile,
  ComponentType,
  ConfigurationModel,
} from '@edulab/protocol';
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
const print = (value: NepoExpr): NepoStmt => ({
  kind: 'SerialWriteActionStmt',
  meta: meta('p'),
  value,
});

const codegen: CodegenProfile = { runtime: 'pybricks-movehub', integersOnly: true };

const component = (
  name: string,
  componentType: ComponentType,
  connections: Record<string, string> = {},
) => ({ id: name, name, componentType, isBuiltin: false, connections, properties: {} });

/** The BOOST starter bot: the hub's motors A and B drive, colour on C, a motor on D. */
const config: ConfigurationModel = {
  robot: 'spikePybricks',
  wheelDiameterCm: 3.04,
  trackWidthCm: 9.6,
  components: {
    A: component('A', 'MOTOR', { PORT: 'A' }),
    B: component('B', 'MOTOR', { PORT: 'B' }),
    _D: component('_D', 'DIFFERENTIALDRIVE', { MOTOR_L: 'A', MOTOR_R: 'B' }),
    C: component('C', 'COLOR', { PORT: 'C' }),
    D: component('D', 'MOTOR', { PORT: 'D' }),
    K: component('K', 'KEYS', { PORT: 'CENTER' }),
    _R: component('_R', 'RGBLED'),
  },
};

function python(statements: NepoStmt[]): string {
  const program: NepoProgram = {
    robot: 'spikePybricks',
    startMeta: meta('start'),
    globalVariables: [],
    methods: [],
    mainStatements: statements,
  };
  return generatePythonSource(program, config, codegen);
}

/** Float literals such as `1.5`, outside texts. */
const FLOAT_LITERAL = /(?<![\w"'.])\d+\.\d+/;

describe('Pybricks Python generator for the Move hub', () => {
  it('drives in whole millimetres and degrees', () => {
    const code = python([
      {
        kind: 'DriveActionStmt',
        meta: meta('d'),
        direction: 'BACKWARD',
        speed: num(30),
        distance: num(10),
      },
      { kind: 'TurnActionStmt', meta: meta('t'), direction: 'LEFT', speed: num(30) },
      {
        kind: 'CurveActionStmt',
        meta: meta('c'),
        direction: 'FOREWARD',
        speedLeft: num(10),
        speedRight: num(30),
        distance: num(20),
      },
    ]);
    expect(code).toMatch(
      /^from pybricks\.hubs import MoveHub\nfrom pybricks\.pupdevices import Motor\nfrom pybricks\.parameters import Port, Color, Direction\nfrom pybricks\.robotics import DriveBase\nfrom pybricks\.tools import wait\n/,
    );
    expect(code).toContain('WHEEL_DIAMETER = 30\nTRACKWIDTH = 96\n');
    // The motors accelerate at 12000 °/s², below the firmware's limit of 20000.
    expect(code).toContain(
      'drive_base.settings(straight_acceleration=3133, turn_acceleration=3750)',
    );
    expect(code).toContain('    return min(max(percent, -100), 100) * 12');
    expect(code).toContain('    return diameter * 355 // 113');
    expect(code).toContain(
      '    drive_base.drive(0, -get_deg_sec_from_percent(30) * WHEEL_DIAMETER // TRACKWIDTH)',
    );
    expect(code).toContain('    tank_drive_dist(20, 10, 30)');
    expect(code).not.toMatch(FLOAT_LITERAL);
    expect(code).not.toContain('math');
  });

  it('reads the colour sensor, encoders, tilt, gestures and the button in whole numbers', () => {
    const code = python([
      print(sensor('COLOR', 'COLOUR', 'C')),
      print(sensor('COLOR', 'RGB', 'C')),
      print(sensor('ENCODER', 'ROTATIONS', 'D')),
      print(sensor('ENCODER', 'DISTANCE', 'A')),
      print(sensor('GYRO', 'ANGLE', '_A', 'Y')),
      print(sensor('GESTURE', 'SHAKE', '_A')),
      print(sensor('KEYS', 'PRESSED', 'K')),
    ]);
    expect(code).toContain('color_sensor_C = ColorDistanceSensor(Port.C)');
    expect(code).toContain('    print(color_sensor_C.color())');
    expect(code).toContain('    print(hsv2rgb(color_sensor_C.hsv()))');
    expect(code).toContain('    print((motor_D.angle() // 360))');
    // 30 mm wheels have a circumference of 94 mm.
    expect(code).toContain('    print((motor_A.angle() * 94 // 3600))');
    expect(code).toContain('    print(hub.imu.tilt()[1])');
    expect(code).toContain('    print(is_shaken())');
    expect(code).toContain('    print((Button.CENTER in hub.buttons.pressed()))');
    // The button would stop the program otherwise.
    expect(code).toContain('hub.system.set_stop_button(None)');
    expect(code).not.toMatch(FLOAT_LITERAL);
    expect(code).not.toContain('math');
  });

  it('draws random numbers without the random module', () => {
    const code = python([
      print({ kind: 'MathRandomIntExpr', meta: meta('r'), from: num(1), to: num(6) }),
    ]);
    expect(code).toContain('    print(randint(int(1), int(6)))');
    expect(code).toContain('_rand = (hub.battery.voltage() + hub.battery.current()) % 65536 + 1');
    expect(code).not.toContain('random.');
  });

  it('lights the hub and blinks red on an error', () => {
    const code = python([
      {
        kind: 'LedOnActionStmt',
        meta: meta('l'),
        port: '_R',
        color: { kind: 'ColorConst', meta: meta('c'), hexValue: '#0ba845' },
      },
    ]);
    expect(code).toContain('    hub_light_on(Color.GREEN)');
    expect(code).toContain('        hub.light.blink(Color.RED, [250, 250])');
  });

  it('supports only what the hub has', () => {
    const show: NepoStmt = {
      kind: 'DisplayTextActionStmt',
      meta: meta('t'),
      mode: 'TEXT',
      text: num(1),
    };
    const tone: NepoStmt = {
      kind: 'ToneActionStmt',
      meta: meta('tone'),
      frequency: num(440),
      duration: num(100),
    };
    expect(supportsNode('python', show, codegen)).toBe(false);
    expect(supportsNode('python', tone, codegen)).toBe(false);
    expect(supportsNode('python', sensor('GYRO', 'ANGLE', '_A', 'X'), codegen)).toBe(true);
    expect(supportsNode('python', sensor('GYRO', 'ANGLE', '_A', 'Z'), codegen)).toBe(false);
    expect(supportsNode('python', sensor('GYRO', 'RATE', '_A', 'X'), codegen)).toBe(false);
    expect(supportsNode('python', sensor('ULTRASONIC', 'DISTANCE', 'C'), codegen)).toBe(false);
  });

  it('reads the relative distance of the Color & Distance sensor, which no other robot has', () => {
    expect(python([print(sensor('COLOR', 'DISTANCE', 'C'))])).toContain(
      '    print(color_sensor_C.distance())',
    );
    const distance = sensor('COLOR', 'DISTANCE', 'C');
    expect(supportsNode('python', distance, codegen)).toBe(true);
    expect(supportsNode('python', distance, { runtime: 'pybricks' })).toBe(false);
    expect(supportsNode('cpp', distance, { runtime: 'mbot' })).toBe(false);
  });

  it('offers the distance mode with the colour channels to robots with both features', () => {
    const modes = (features: CodegenFeature[]) =>
      blockSpecs({ features, dataTypes: [] })
        .get('robSensors_colour_getSample')
        ?.fields.find((f) => f.name === 'MODE')?.options;
    expect(modes(['colour-channels', 'colour-distance'])).toEqual([
      'COLOUR',
      'LIGHT',
      'AMBIENTLIGHT',
      'REDCHANNEL',
      'GREENCHANNEL',
      'BLUECHANNEL',
      'DISTANCE',
    ]);
    expect(modes(['colour-channels'])).not.toContain('DISTANCE');
  });

  it('offers a hub without a gyro only the tilt about x and y', () => {
    const fields = blockSpecs({ features: ['hub-tilt'], dataTypes: [] }).get(
      'robSensors_gyro_getSample',
    )?.fields;
    expect(fields?.map((f) => [f.name, f.options])).toEqual([['SLOT', ['X', 'Y']]]);
  });
});
