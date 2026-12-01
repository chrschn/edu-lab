import { getRequiredPlatformManifest } from '@edulab/platforms';
import type { ConfigurationModel, RobotId } from '@edulab/protocol';
import { C } from '@edulab/protocol';
import { describe, expect, it } from 'vitest';
import type { BlocklyBlockState, NepoProgram } from '../index.js';
import {
  generateCppSource,
  generatePythonSource,
  generateStackMachineBytecode,
  migrateLegacyXml,
  parseBlocklyWorkspaceToAst,
  validateProgramAgainstConfiguration,
} from '../index.js';

const num = (id: string, value: number) =>
  `<block type="math_number" id="${id}"><field name="NUM">${value}</field></block>`;

/** A legacy block that shows the value of the sensor block `sensor`. */
const show = (id: string, sensor: string) =>
  `<block type="robActions_display_text" id="${id}"><field name="TYPE">TEXT</field>` +
  `<value name="OUT">${sensor}</value></block>`;

/** A legacy sensor block of `type` on `port`. */
const sensor = (id: string, type: string, mode: string, port: string) =>
  `<block type="${type}" id="${id}"><mutation mode="${mode}"></mutation>` +
  `<field name="MODE">${mode}</field><field name="SENSORPORT">${port}</field>` +
  '<field name="SLOT"></field></block>';

/** Legacy blocks of every part of the Calli:bot, as the legacy lab saved them. */
const CALLIBOT_STATEMENTS = [
  `<block type="mbedActions_motor_on" id="motorOn"><field name="MOTORPORT">M</field><value name="POWER">${num('p', 30)}</value></block>`,
  '<block type="mbedActions_motor_stop" id="motorStop"><field name="MOTORPORT">M2</field><field name="MODE">FLOAT</field></block>',
  `<block type="mbedActions_motors_on" id="motorsOn"><field name="A">M2</field><field name="B">M</field><value name="POWER_A">${num('pa', 20)}</value><value name="POWER_B">${num('pb', 40)}</value></block>`,
  '<block type="mbedActions_motors_stop" id="motorsStop"></block>',
  '<block type="actions_rgbLed_on" id="rgbOn"><field name="ACTORPORT">R</field><value name="COLOUR"><block type="mbedColour_picker" id="col"><field name="COLOUR">#ff0000</field></block></value></block>',
  '<block type="actions_rgbLed_off" id="rgbOff"><field name="ACTORPORT">R4</field></block>',
  '<block type="actions_led" id="ledOn"><field name="ACTORPORT">L2</field><field name="MODE">ON</field></block>',
  '<block type="actions_led" id="ledOff"><field name="ACTORPORT">L</field><field name="MODE">OFF</field></block>',
  `<block type="mbedActions_servo_set" id="servo"><field name="PIN_PORT">S</field><value name="VALUE">${num('angle', 90)}</value></block>`,
  show('showU', sensor('u', 'robSensors_ultrasonic_getSample', 'DISTANCE', 'U')),
  show('showI', sensor('i', 'robSensors_infrared_getSample', 'LINE', 'I')),
  show('showK', sensor('k', 'robSensors_keyc_getSample', 'PRESSED', 'K1')),
].join('');

const callibotPart = (type: string, name: string, port?: string) =>
  `<block type="${type}" id="conf_${name}" intask="true" movable="false"><field name="NAME">${name}</field>` +
  `${port ? `<field name="PORT">${port}</field>` : ''}`;

/** The Calli:bot of the legacy configuration toolbox, with its parts chained on its bus. */
const CALLIBOT_CONFIGURATION = [
  ['robConf_motorc', 'M', 'MOTOR_L'],
  ['robConf_motorc', 'M2', 'MOTOR_R'],
  ['robConf_rgbled', 'R', 'RGBLED_LF'],
  ['robConf_rgbled', 'R2', 'RGBLED_RF'],
  ['robConf_rgbled', 'R3', 'RGBLED_LR'],
  ['robConf_rgbled', 'R4', 'RGBLED_RR'],
  ['robConf_led', 'L', 'LED_L'],
  ['robConf_led', 'L2', 'LED_R'],
  ['robConf_infrared', 'I', 'INFRARED_L'],
  ['robConf_infrared', 'I2', 'INFRARED_R'],
  ['robConf_ultrasonicc', 'U'],
  ['robConf_keyc', 'K1', 'KEY_FL'],
  ['robConf_keyc', 'K2', 'KEY_FR'],
  ['robConf_servoc', 'S', 'SERVO_S1'],
  ['robConf_servoc', 'S2', 'SERVO_S2'],
].reduceRight(
  (next, [type, name, port]) =>
    `${callibotPart(type, name, port)}${next ? `<next>${next}</next>` : ''}</block>`,
  '',
);

/** A legacy project of `robot` with `statements` and the Calli:bot configuration. */
function legacyProject(robot: RobotId, statements: string) {
  const blockSet = (content: string) =>
    `<block_set xmlns="http://de.fhg.iais.roberta.blockly" robottype="${robot}" xmlversion="3.1">` +
    `<instance x="0" y="0">${content}</instance></block_set>`;
  const xml =
    '<export xmlns="http://de.fhg.iais.roberta.blockly"><program>' +
    blockSet(
      '<block type="robControls_start" id="start" deletable="false">' +
        `<mutation declare="false"></mutation><field name="DEBUG">FALSE</field></block>${statements}`,
    ) +
    '</program><config>' +
    blockSet(
      '<block type="robConf_callibot2" id="cb"><field name="NAME">C</field>' +
        `<statement name="BUS">${CALLIBOT_CONFIGURATION}</statement></block>`,
    ) +
    '</config></export>';
  const { programWorkspace, configuration } = migrateLegacyXml(xml, robot);
  return { program: parseBlocklyWorkspaceToAst(programWorkspace, robot), configuration };
}

/** The code of `program` for `robot`, in its target language. */
function code(robot: RobotId, program: NepoProgram, config: ConfigurationModel): string {
  const { codegen } = getRequiredPlatformManifest(robot);
  return robot === 'calliopev3'
    ? generatePythonSource(program, config, codegen)
    : generateCppSource(program, config, codegen);
}

const presetConfig = (robot: RobotId, presetId: string) => {
  const preset = getRequiredPlatformManifest(robot).presetConfigurations.find(
    (p) => p.id === presetId,
  );
  if (!preset) throw new Error(`No preset ${presetId}`);
  return preset.configuration;
};

/** A program of the lab's blocks, in the order given. */
function program(robot: RobotId, blocks: BlocklyBlockState[]): NepoProgram {
  const start = [{ type: 'robControls_start', id: 'start' }, ...blocks].reduceRight<
    BlocklyBlockState | undefined
  >((next, block) => ({ ...block, ...(next ? { next: { block: next } } : {}) }), undefined);
  return parseBlocklyWorkspaceToAst(
    { blocks: { languageVersion: 0, blocks: start ? [start] : [] } },
    robot,
  );
}

const numberInput = (name: string, value: number) => ({
  [name]: { block: { type: 'math_number', id: `${name}_n`, fields: { NUM: value } } },
});

describe('Calli:bot', () => {
  it('migrates the legacy Calli:bot with all its parts onto their connectors', () => {
    const { configuration } = legacyProject('calliope2017NoBlue', '');
    const connections = Object.fromEntries(
      Object.values(configuration.components)
        .filter((c) => !c.isBuiltin)
        .map((c) => [c.name, `${c.componentType}:${c.connections.PORT ?? ''}`]),
    );
    expect(connections).toEqual({
      C: 'CALLIBOT:',
      M: 'MOTOR:MOTOR_L',
      M2: 'MOTOR:MOTOR_R',
      R: 'RGBLED:RGBLED_LF',
      R2: 'RGBLED:RGBLED_RF',
      R3: 'RGBLED:RGBLED_LR',
      R4: 'RGBLED:RGBLED_RR',
      L: 'LED:LED_L',
      L2: 'LED:LED_R',
      I: 'INFRARED:IR_L',
      I2: 'INFRARED:IR_R',
      U: 'ULTRASONIC:U',
      K1: 'KEYS:KEY_FL',
      K2: 'KEYS:KEY_FR',
      S: 'SERVO:SERVO_S1',
      S2: 'SERVO:SERVO_S2',
    });
  });

  it('validates legacy programs of every part without errors', () => {
    for (const robot of ['calliope2017NoBlue', 'calliopev3'] as const) {
      const { program: ast, configuration } = legacyProject(robot, CALLIBOT_STATEMENTS);
      const manifest = getRequiredPlatformManifest(robot);
      const errors = validateProgramAgainstConfiguration(
        ast,
        configuration,
        manifest,
      ).diagnostics.filter((d) => d.severity === 'error');
      expect(errors, robot).toEqual([]);
    }
  });

  it('validates the Calli:bot preset without errors', () => {
    for (const robot of ['calliope2017NoBlue', 'calliopev3'] as const) {
      const manifest = getRequiredPlatformManifest(robot);
      const errors = validateProgramAgainstConfiguration(
        program(robot, [{ type: 'mbedActions_motors_stop', id: 'stop' }]),
        presetConfig(robot, 'callibot2'),
        manifest,
      ).diagnostics.filter((d) => d.severity === 'error');
      expect(errors, robot).toEqual([]);
    }
  });

  it('generates C++ for the Calliope mini 1.0 to 2.0', () => {
    const { program: ast, configuration } = legacyProject(
      'calliope2017NoBlue',
      CALLIBOT_STATEMENTS,
    );
    const source = code('calliope2017NoBlue', ast, configuration);
    expect(source).toContain(
      [
        'MicroBit _uBit;',
        'MicroBitI2C _i2c(MICROBIT_PIN_P20, MICROBIT_PIN_P19);',
        'char _buf[5] = { 0, 0, 0, 0, 0 };',
        'uint8_t _cbLedState = 0x00;',
      ].join('\n'),
    );
    expect(source).toContain('    _uBit.init();\n    _cbInit(_buf, &_i2c, &_uBit);');
    expect(source).toContain(
      [
        '    _cbSetMotor(_buf, &_i2c, 0, 30);',
        '    _cbSetMotor(_buf, &_i2c, 2, 0);',
        '    _cbSetMotors(_buf, &_i2c, 40, 20);',
        '    _cbSetMotors(_buf, &_i2c, 0, 0);',
        '    _cbSetRGBLed(_buf, &_i2c, 1, MicroBitColor(255, 0, 0, 255));',
        '    _cbSetRGBLed(_buf, &_i2c, 3, 0);',
        '    _cbSetLed(_buf, &_i2c, _cbLedState, 2, 1);',
        '    _cbSetLed(_buf, &_i2c, _cbLedState, 1, 0);',
        '    _cbSetServo(_buf, &_i2c, 0x14, 90);',
        '    _uBit.display.scroll(ManagedString(_cbGetSampleUltrasonic(_buf, &_i2c)));',
        '    _uBit.display.scroll(ManagedString(_cbGetSampleInfrared(_buf, &_i2c, 2)));',
        '    _uBit.display.scroll(ManagedString(_cbGetSampleBumperKey(_buf, &_i2c, 1)));',
        '    _cbStop(_buf, &_i2c);',
        '    release_fiber();',
      ].join('\n'),
    );
  });

  it('generates MicroPython for the Calliope mini V3', () => {
    const { program: ast, configuration } = legacyProject('calliopev3', CALLIBOT_STATEMENTS);
    const source = code('calliopev3', ast, configuration);
    expect(source).toContain('from callibot2 import Callibot2\n\ncallibot = Callibot2()');
    expect(source).toContain(
      [
        'try:',
        '    callibot.set_speed_motor(1, 30)',
        '    callibot.stop_motor(2)',
        '    callibot.set_speed(40, 20)',
        '    callibot.stop()',
        '    callibot.set_rgb_led(1, (255, 0, 0))',
        '    callibot.set_rgb_led(3, (0, 0, 0))',
        '    callibot.set_red_led_on(2)',
        '    callibot.set_red_led_off(1)',
        '    callibot.servo(1, 90)',
        '    display.scroll(str(callibot.get_ultrasonic_sensor()))',
        '    display.scroll(str(callibot.get_line_sensor(1)))',
        '    display.scroll(str(callibot.get_bumper_sensor(1)))',
        'finally:',
        '    callibot.stop()',
      ].join('\n'),
    );
  });

  it('reads the bumpers when any key is read', () => {
    const anyKey = program('calliopev3', [
      {
        type: 'robActions_display_text',
        id: 'show',
        inputs: {
          OUT: {
            block: {
              type: 'robSensors_key_getSample',
              id: 'key',
              fields: { SENSORPORT: C.ANY },
            },
          },
        },
      },
    ]);
    const source = code('calliopev3', anyKey, presetConfig('calliopev3', 'callibot2'));
    expect(source).toContain('callibot = Callibot2()');
    expect(source).toContain('callibot.get_bumper_sensor(1)');
  });

  it('sets up no Calli:bot for programs that use none of its parts', () => {
    const config = presetConfig('calliopev3', 'callibot2');
    const ast = program('calliopev3', [{ type: 'robActions_display_clear', id: 'clear' }]);
    expect(code('calliopev3', ast, config)).not.toContain('callibot');
    const cpp = program('calliope2017NoBlue', [{ type: 'robActions_display_clear', id: 'clear' }]);
    expect(
      code('calliope2017NoBlue', cpp, presetConfig('calliope2017NoBlue', 'callibot2')),
    ).not.toContain('_i2c');
  });

  it('runs both motors in the simulation', () => {
    const ast = program('calliope2017NoBlue', [
      {
        type: 'mbedActions_motors_on',
        id: 'on',
        fields: { A: 'M_L', B: 'M_R' },
        inputs: { ...numberInput('POWER_A', 20), ...numberInput('POWER_B', 40) },
      },
      { type: 'mbedActions_motors_stop', id: 'stop' },
    ]);
    const { ops } = generateStackMachineBytecode(
      ast,
      presetConfig('calliope2017NoBlue', 'callibot2'),
    );
    const motorOps = ops
      .filter((op) => op.opc === C.MOTOR_ON_ACTION || op.opc === C.MOTOR_STOP)
      .map((op) => `${String(op.opc)} ${String(op[C.PORT])}`);
    expect(motorOps).toEqual([
      `${C.MOTOR_ON_ACTION} motor_l`,
      `${C.MOTOR_ON_ACTION} motor_r`,
      `${C.MOTOR_STOP} motor_l`,
      `${C.MOTOR_STOP} motor_r`,
    ]);
  });

  it('reports a pair of motors that names one motor twice', () => {
    const robot = 'calliope2017NoBlue';
    const ast = program(robot, [
      {
        type: 'mbedActions_motors_on',
        id: 'on',
        fields: { A: 'M_L', B: 'M_L' },
        inputs: { ...numberInput('POWER_A', 20), ...numberInput('POWER_B', 40) },
      },
    ]);
    const { diagnostics } = validateProgramAgainstConfiguration(
      ast,
      presetConfig(robot, 'callibot2'),
      getRequiredPlatformManifest(robot),
    );
    expect(diagnostics.map((d) => d.code)).toContain('SAME_MOTOR_TWICE');
  });
});

describe('Calliope motors and servos', () => {
  /** The standard configuration with motors on A and B and a servo on pin P1. */
  const withMotors = (robot: RobotId): ConfigurationModel => {
    const config = presetConfig(robot, 'standard');
    const component = (name: string, componentType: string, port: string) => ({
      id: name,
      name,
      componentType,
      isBuiltin: false,
      connections: { PORT: port },
      properties: {},
    });
    return {
      ...config,
      components: {
        ...config.components,
        A: component('A_MOTOR', 'MOTOR', 'A'),
        B: component('B_MOTOR', 'MOTOR', 'B'),
        S: component('S', 'SERVO', '1'),
      },
    };
  };

  const motorProgram = (robot: RobotId) =>
    program(robot, [
      {
        type: 'mbedActions_motors_on',
        id: 'on',
        fields: { A: 'B_MOTOR', B: 'A_MOTOR' },
        inputs: { ...numberInput('POWER_A', 20), ...numberInput('POWER_B', 40) },
      },
      {
        type: 'robActions_servo_on_for_ardu',
        id: 'servo',
        fields: { MOTORPORT: 'S' },
        inputs: numberInput('POWER', 45),
      },
      { type: 'mbedActions_motors_stop', id: 'stop' },
    ]);

  it('generates C++ for the board motors and a servo on a pin', () => {
    const robot = 'calliope2017NoBlue';
    const source = code(robot, motorProgram(robot), withMotors(robot));
    expect(source).toContain(
      [
        '    _uBit.soundmotor.motorBOn(20);',
        '    _uBit.soundmotor.motorAOn(40);',
        '    _uBit.io.P0.setServoValue(45);',
        '    _uBit.soundmotor.motorAOff();',
        '    _uBit.soundmotor.motorBOff();',
      ].join('\n'),
    );
    expect(source).not.toContain('_i2c');
  });

  it('generates MicroPython for the board motors and a servo on a pin', () => {
    const robot = 'calliopev3';
    const source = code(robot, motorProgram(robot), withMotors(robot));
    expect(source).toContain('def _setMotor(port, speed):');
    expect(source).toContain('def _servoAngle(angle):');
    expect(source).toContain(
      [
        '_setBothMotors(40, 20)',
        'pin1.set_analog_period(20)',
        'pin1.write_analog(_servoAngle(45))',
        '_setMotor("A", 0)',
        '_setMotor("B", 0)',
      ].join('\n'),
    );
    expect(source).not.toContain('callibot');
  });
});
