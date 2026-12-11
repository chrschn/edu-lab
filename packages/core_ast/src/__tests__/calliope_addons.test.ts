import { getRequiredPlatformManifest } from '@edulab/platforms';
import type { ConfigComponentInstance, ConfigurationModel, RobotId } from '@edulab/protocol';
import { C } from '@edulab/protocol';
import { describe, expect, it } from 'vitest';
import type { BlocklyBlockState, NepoProgram } from '../index.js';
import {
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
const value = (name: string, block: string) => `<value name="${name}">${block}</value>`;
const show = (id: string, block: string) =>
  `<block type="robActions_display_text" id="show_${id}"><field name="TYPE">TEXT</field>` +
  `${value('OUT', block)}</block>`;
const sensor = (type: string, id: string, fields: string) =>
  show(id, `<block type="robSensors_${type}_getSample" id="${id}">${fields}</block>`);

/** Every add-on block, as the legacy lab saved them; legacy XML lists them one after another. */
const LEGACY_STATEMENTS = [
  `<block type="mbedActions_ledBar_set" id="ledbar">${value('X', num('x', 3))}${value('BRIGHTNESS', num('b', 7))}</block>`,
  `<block type="mbedActions_fourDigitDisplay_show" id="fdd">${value('VALUE', num('v', 42))}` +
    `${value('POSITION', num('p', 1))}` +
    `${value('COLON', '<block type="logic_boolean" id="colon"><field name="BOOL">TRUE</field></block>')}</block>`,
  '<block type="mbedActions_fourDigitDisplay_clear" id="fddClear"></block>',
  '<block type="mbedActions_motionkit_single_set" id="kitLeft">' +
    '<field name="MOTORPORT">C17</field><field name="DIRECTION">FOREWARD</field></block>',
  '<block type="mbedActions_motionkit_single_set" id="kitBoth">' +
    '<field name="MOTORPORT">BOTH</field><field name="DIRECTION">OFF</field></block>',
  '<block type="mbedActions_motionkit_dual_set" id="kitDual">' +
    '<field name="DIRECTION_LEFT">BACKWARD</field><field name="DIRECTION_RIGHT">FOREWARD</field></block>',
  '<block type="mbedActions_switch_led_matrix" id="matrixOff"><field name="STATE">OFF</field></block>',
  sensor(
    'accelerometer',
    'accelX',
    '<mutation mode="VALUE"></mutation><field name="MODE">VALUE</field>' +
      '<field name="SENSORPORT"></field><field name="SLOT">X</field>',
  ),
  sensor(
    'accelerometer',
    'accelStrength',
    '<mutation mode="VALUE"></mutation><field name="MODE">VALUE</field>' +
      '<field name="SENSORPORT"></field><field name="SLOT">STRENGTH</field>',
  ),
  sensor(
    'humidity',
    'humidity',
    '<mutation mode="HUMIDITY"></mutation><field name="MODE">HUMIDITY</field>' +
      '<field name="SENSORPORT">H</field><field name="SLOT"></field>',
  ),
  sensor(
    'humidity',
    'temperature',
    '<mutation mode="TEMPERATURE"></mutation><field name="MODE">TEMPERATURE</field>' +
      '<field name="SENSORPORT">H</field><field name="SLOT"></field>',
  ),
  sensor(
    'moisture',
    'moisture',
    '<mutation mode="VALUE"></mutation><field name="MODE">VALUE</field>' +
      '<field name="SENSORPORT">M</field><field name="SLOT"></field>',
  ),
  ...['COLOUR', 'LIGHT', 'RGB'].map((mode) =>
    sensor(
      'colourtcs3472',
      `tcs${mode}`,
      `<mutation mode="${mode}"></mutation><field name="MODE">${mode}</field>` +
        '<field name="SENSORPORT">F</field><field name="SLOT"></field>',
    ),
  ),
].join('');

/** The legacy configuration blocks of the accelerometer and modules, as `[type, name, pin, fields]`. */
const LEGACY_MODULES: ReadonlyArray<readonly [string, string, string, string?]> = [
  ['robConf_accelerometer', '_A', ''],
  ['robConf_ledbar', 'LB', '5'],
  ['robConf_fourdigitdisplay', 'D', '5'],
  ['robConf_humidity', 'H', '5'],
  ['robConf_moisture', 'M', '1'],
  [
    'robConf_colourtcs3472',
    'F',
    'A0',
    '<field name="GAIN">4X</field><field name="I_TIME">24MS</field>',
  ],
];

/** A legacy project of `robot` with all add-on blocks and modules. */
function legacyProject(robot: RobotId) {
  const blockSet = (content: string) =>
    `<block_set xmlns="http://de.fhg.iais.roberta.blockly" robottype="${robot}" xmlversion="3.1">` +
    `${content}</block_set>`;
  const modules = LEGACY_MODULES.map(
    ([type, name, pin, fields = ''], i) =>
      `<instance x="${i * 100}" y="0"><block type="${type}" id="${name}">` +
      `<field name="NAME">${name}</field>${pin ? `<field name="PIN1">${pin}</field>` : ''}` +
      `${fields}</block></instance>`,
  ).join('');
  const xml =
    '<export xmlns="http://de.fhg.iais.roberta.blockly"><program>' +
    blockSet(
      '<instance x="0" y="0"><block type="robControls_start" id="start" deletable="false">' +
        '<mutation declare="false"></mutation><field name="DEBUG">FALSE</field></block>' +
        `${LEGACY_STATEMENTS}</instance>`,
    ) +
    `</program><config>${blockSet(modules)}</config></export>`;
  const { programWorkspace, configuration } = migrateLegacyXml(xml, robot);
  return { program: parseBlocklyWorkspaceToAst(programWorkspace, robot), configuration };
}

const standardConfig = (robot: RobotId) =>
  getRequiredPlatformManifest(robot).presetConfigurations[0].configuration;

/** The standard configuration of `robot` with the given extra components. */
function configWith(
  robot: RobotId,
  extra: ReadonlyArray<readonly [string, string, string]>,
): ConfigurationModel {
  const config = standardConfig(robot);
  const components: Record<string, ConfigComponentInstance> = { ...config.components };
  for (const [name, componentType, port] of extra) {
    components[name] = {
      id: name,
      name,
      componentType,
      isBuiltin: false,
      connections: { PORT: port },
      properties: {},
      position: { x: 0, y: 0 },
    };
  }
  return { ...config, components };
}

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

const MOTION_KIT: BlocklyBlockState = {
  type: 'mbedActions_motionkit_dual_set',
  id: 'kit',
  fields: { DIRECTION_LEFT: 'FOREWARD', DIRECTION_RIGHT: 'BACKWARD' },
};

/** The codes of the diagnostics on the block `blockId`. */
function diagnosticCodes(
  robot: RobotId,
  prog: NepoProgram,
  config: ConfigurationModel,
  blockId: string,
): string[] {
  return validateProgramAgainstConfiguration(prog, config, getRequiredPlatformManifest(robot))
    .diagnostics.filter((d) => d.blockId === blockId)
    .map((d) => d.code);
}

describe('Calliope add-on modules', () => {
  it('migrates the legacy modules onto the Grove and I2C sockets', () => {
    const { configuration } = legacyProject('calliopev3');
    const modules = Object.fromEntries(
      Object.values(configuration.components)
        .filter((c) => !c.isBuiltin)
        .map((c) => [c.name, `${c.componentType}:${c.connections.PORT ?? ''}`]),
    );
    expect(modules).toEqual({
      _A: 'ACCELEROMETER:',
      LB: 'LEDBAR:5',
      D: 'FOURDIGITDISPLAY:5',
      H: 'HUMIDITY:5',
      M: 'MOISTURE:5',
      F: 'TCS3472:4',
    });
    expect(configuration.components.F.properties).toMatchObject({ GAIN: '4X', I_TIME: '24MS' });
  });

  it('parses the legacy blocks', () => {
    const { program: prog } = legacyProject('calliopev3');
    const statements = prog.mainStatements;
    expect(statements.slice(0, 7)).toMatchObject([
      { kind: 'LedBarSetActionStmt', led: { value: 3 }, brightness: { value: 7 } },
      { kind: 'FourDigitDisplayShowActionStmt', value: { value: 42 }, colon: { value: true } },
      { kind: 'FourDigitDisplayClearActionStmt' },
      { kind: 'MotionKitActionStmt', left: 'FOREWARD', right: undefined },
      { kind: 'MotionKitActionStmt', left: 'OFF', right: 'OFF' },
      { kind: 'MotionKitActionStmt', left: 'BACKWARD', right: 'FOREWARD' },
      { kind: 'SwitchLedMatrixActionStmt', on: false },
    ]);
    const sensors = statements
      .slice(7)
      .map((s) => (s.kind === 'DisplayTextActionStmt' ? s.text : s));
    expect(sensors).toMatchObject([
      { kind: 'SensorExpr', sensorType: 'ACCELEROMETER', slot: 'X' },
      { kind: 'SensorExpr', sensorType: 'ACCELEROMETER', slot: 'STRENGTH' },
      { kind: 'SensorExpr', sensorType: 'HUMIDITY', mode: 'HUMIDITY', port: 'H' },
      { kind: 'SensorExpr', sensorType: 'HUMIDITY', mode: 'TEMPERATURE' },
      { kind: 'SensorExpr', sensorType: 'MOISTURE', port: 'M' },
      { kind: 'SensorExpr', sensorType: 'TCS3472', mode: 'COLOUR', port: 'F' },
      { kind: 'SensorExpr', sensorType: 'TCS3472', mode: 'LIGHT' },
      { kind: 'SensorExpr', sensorType: 'TCS3472', mode: 'RGB' },
    ]);
    expect(checkProgramTypes(prog)).toEqual([]);
  });

  it('generates C++ for the Calliope mini 1.0 to 2.0', () => {
    const robot = 'calliope2017NoBlue';
    const { program: prog, configuration } = legacyProject(robot);
    const cpp = generateCppSource(prog, configuration, getRequiredPlatformManifest(robot).codegen);
    for (const line of [
      '#include "FourDigitDisplay.h"',
      '#include "Grove_LED_Bar.h"',
      '#include "Sht31.h"',
      'FourDigitDisplay _fdd(MICROBIT_PIN_P2, MICROBIT_PIN_P8);',
      'Grove_LED_Bar _ledBar(MICROBIT_PIN_P8, MICROBIT_PIN_P2);',
      'Sht31 _sht31 = Sht31(MICROBIT_PIN_P8, MICROBIT_PIN_P2);',
      'MicroBitI2C _i2c(MICROBIT_PIN_P20, MICROBIT_PIN_P19);',
      'char _buf[8] = { 0, 0, 0, 0, 0, 0, 0, 0 };',
      '    _TCS3472_init(_buf, &_i2c, TCS3472_INTEGRATIONTIME_24MS, TCS3472_GAIN_4X);',
      '    _TCS3472_time = TCS3472_INTEGRATIONTIME_24MS;',
      '    _ledBar.setLed(3, 7);',
      '    _fdd.show(42, 1, true);',
      '    _fdd.clear();',
      // Left forwards; both off; left backwards and right forwards
      '    _uBit.io.P8.setServoValue(180);',
      '    _uBit.io.P2.setAnalogValue(0);\n    _uBit.io.P8.setAnalogValue(0);',
      '    _uBit.io.P2.setServoValue(0);\n    _uBit.io.P8.setServoValue(0);',
      '    _uBit.display.disable();',
      '_uBit.accelerometer.getX()',
      '_uBit.accelerometer.getStrength()',
      '_sht31.readHumidity()',
      '_sht31.readTemperature()',
      '(((float) _uBit.io.P2.getAnalogValue() / 950) * 100)',
      '_TCS3472_getColor(_buf, _TCS3472_color, &_i2c, &_uBit, _TCS3472_time)',
      '_TCS3472_getLight(_buf, &_i2c, &_uBit, _TCS3472_time)',
      '_TCS3472_getRGB(_buf, _TCS3472_rgb, &_i2c, &_uBit, _TCS3472_time)',
    ]) {
      expect(cpp).toContain(line);
    }
    // Without the modules, nothing of them is set up.
    const plain = generateCppSource(
      program(robot, []),
      configuration,
      getRequiredPlatformManifest(robot).codegen,
    );
    expect(plain).not.toMatch(/_fdd|_ledBar|_sht31|_TCS3472|_i2c/);
  });

  it('generates MicroPython for the Calliope mini V3', () => {
    const robot = 'calliopev3';
    const { program: prog, configuration } = legacyProject(robot);
    const python = generatePythonSource(
      prog,
      configuration,
      getRequiredPlatformManifest(robot).codegen,
    );
    for (const line of [
      'from tm1637 import TM1637\n_fdd = TM1637()\n',
      'from sht31 import SHT31\n_sht31 = SHT31()\n',
      'from tcs3472 import tcs3472\n_tcs3472 = tcs3472()\n',
      'def _setLedBar(led, brightness):',
      'def _servoAngle(angle):',
      'pin_A1_RX.set_analog_period(20)\npin_A1_TX.set_analog_period(20)\n',
      '_setLedBar(3, 7)\n',
      '_fdd.show(str(int(42)), 1, True)\n',
      '_fdd.clear()\n',
      'pin_A1_TX.write_analog(_servoAngle(180))\n',
      'pin_A1_RX.write_analog(0)\npin_A1_TX.write_analog(0)\n',
      'pin_A1_RX.write_analog(_servoAngle(0))\npin_A1_TX.write_analog(_servoAngle(0))\n',
      'display.off()\n',
      'accelerometer.get_x()',
      'math.sqrt(accelerometer.get_x() ** 2 + accelerometer.get_y() ** 2 + accelerometer.get_z() ** 2)',
      '_sht31.get_temp_humi("h")',
      '_sht31.get_temp_humi("t")',
      '((pin_A1_RX.read_analog() / 950) * 100)',
      '_tcs3472.rgb()',
      'int(_tcs3472.light() / 40)',
      'list(_tcs3472.rgb())',
    ]) {
      expect(python).toContain(line);
    }
  });

  it('is offered on the Calliopes for the configured modules only', () => {
    const offered = (robot: RobotId, config: ConfigurationModel) =>
      filterToolboxPlacements(getRequiredPlatformManifest(robot), config, 'expert')
        .map((p) => p.blockType)
        .filter((type) =>
          /ledBar|fourDigit|motionkit|switch_led|accelerometer|humidity|moisture|tcs3472/.test(
            type,
          ),
        );
    const always = [
      'mbedActions_motionkit_single_set',
      'mbedActions_motionkit_dual_set',
      'mbedActions_switch_led_matrix',
      'robSensors_accelerometer_getSample',
    ];
    for (const robot of [
      'calliope2016',
      'calliope2017',
      'calliope2017NoBlue',
      'calliopev3',
    ] as const) {
      expect(offered(robot, standardConfig(robot)).sort()).toEqual([...always].sort());
      const { configuration } = legacyProject(robot);
      expect(offered(robot, configuration).sort()).toEqual(
        [
          ...always,
          'mbedActions_ledBar_set',
          'mbedActions_fourDigitDisplay_show',
          'mbedActions_fourDigitDisplay_clear',
          'robSensors_humidity_getSample',
          'robSensors_moisture_getSample',
          'robSensors_colourtcs3472_getSample',
        ].sort(),
      );
    }
    // Other boards don't drive the modules; an Arduino reads a humidity sensor on its pin.
    expect(offered('microbitv2', standardConfig('microbitv2'))).toEqual([]);
    expect(offered('uno', configWith('uno', [['H', 'HUMIDITY', '2']]))).toEqual([
      'robSensors_humidity_getSample',
    ]);
  });

  it('requires the configured module', () => {
    const robot = 'calliopev3';
    const blocks: BlocklyBlockState[] = [
      { type: 'mbedActions_ledBar_set', id: 'ledbar' },
      { type: 'mbedActions_fourDigitDisplay_clear', id: 'fdd' },
    ];
    const prog = program(robot, blocks);
    expect(diagnosticCodes(robot, prog, standardConfig(robot), 'ledbar')).toContain(
      'MISSING_CONFIG_COMPONENT',
    );
    expect(diagnosticCodes(robot, prog, standardConfig(robot), 'fdd')).toContain(
      'MISSING_CONFIG_COMPONENT',
    );
    const config = configWith(robot, [['LB', 'LEDBAR', '5']]);
    expect(diagnosticCodes(robot, prog, config, 'ledbar')).not.toContain(
      'MISSING_CONFIG_COMPONENT',
    );
  });

  it('refuses the Motion Kit while other components use its pins', () => {
    const robot = 'calliope2017NoBlue';
    const prog = program(robot, [MOTION_KIT]);
    expect(diagnosticCodes(robot, prog, standardConfig(robot), 'kit')).toEqual(['ROBOT_ONLY']);
    for (const extra of [
      ['U', 'ULTRASONIC', '5'],
      ['S', 'SERVO', 'C16'],
      ['P', 'DIGITALIN', '1'],
    ] as const) {
      expect(diagnosticCodes(robot, prog, configWith(robot, [extra]), 'kit')).toContain(
        'PINS_IN_USE',
      );
    }
    expect(
      diagnosticCodes(robot, prog, configWith(robot, [['S', 'SERVO', 'C04']]), 'kit'),
    ).not.toContain('PINS_IN_USE');
  });

  it('only stands in for the modules in the simulation', () => {
    const robot = 'calliopev3';
    const { program: prog, configuration } = legacyProject(robot);
    const ops = generateStackMachineBytecode(prog, configuration).ops;
    const addonIds = ['ledbar', 'fdd', 'fddClear', 'kitLeft', 'kitBoth', 'kitDual', 'matrixOff'];
    expect(ops.filter((op) => addonIds.includes(String(op[C.BLOCK_ID])))).toEqual([]);
    const constOf = (id: string) =>
      ops.filter((op) => op[C.BLOCK_ID] === id).map((op) => [op[C.EXPR], op[C.VALUE]]);
    expect(constOf('accelX')).toEqual([[C.NUM_CONST, 0]]);
    expect(constOf('humidity')).toEqual([[C.NUM_CONST, 0]]);
    expect(constOf('tcsCOLOUR')).toEqual([[C.COLOR_CONST, '#000000']]);
    expect(constOf('tcsRGB')).toEqual([
      [C.NUM_CONST, 0],
      [C.NUM_CONST, 0],
      [C.NUM_CONST, 0],
      [C.CREATE_LIST, undefined],
    ]);
    const robotOnly = validateProgramAgainstConfiguration(
      prog,
      configuration,
      getRequiredPlatformManifest(robot),
    ).diagnostics.filter((d) => d.code === 'ROBOT_ONLY');
    expect(new Set(robotOnly.map((d) => d.messageI18nKey))).toEqual(
      new Set([
        'VALIDATION_ROBOT_ONLY_ADDON',
        'VALIDATION_ROBOT_ONLY_ACCELEROMETER',
        'VALIDATION_ROBOT_ONLY_DISPLAY_SWITCH',
      ]),
    );
  });
});
