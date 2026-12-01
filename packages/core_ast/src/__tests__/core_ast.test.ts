import { ALL_ROBOT_PLATFORMS, getRequiredPlatformManifest } from '@edulab/platforms';
import { describe, expect, it } from 'vitest';
import {
  blocksRobotRun,
  blocksSimulationRun,
  generateStackMachineBytecode,
  generateTargetSourceCode,
  isParsedBlockType,
  migrateLegacyXml,
  parseBlocklyWorkspaceToAst,
  validateProgramAgainstConfiguration,
} from '../index.js';
import type { ValidationDiagnostic } from '@edulab/protocol';

/** The diagnostics without those of empty inputs, which the test programs leave empty. */
const withoutMissingInputs = (diagnostics: ValidationDiagnostic[]) =>
  diagnostics.filter((d) => d.code !== 'MISSING_INPUT');

describe('@edulab/core-ast', () => {
  it('migrates every block chained on the bus of a legacy Calli:bot', () => {
    const { configuration } = migrateLegacyXml(
      `<block_set robottype="calliope2017NoBlue"><instance x="0" y="0">
        <block type="robConf_callibot2" id="cb"><field name="NAME">C</field>
          <statement name="BUS">
            <block type="robConf_ultrasonic" id="u"><field name="NAME">U1</field>
              <next><block type="robConf_infrared" id="i"><field name="NAME">I1</field></block></next>
            </block>
          </statement>
        </block>
      </instance></block_set>`,
      'calliope2017NoBlue',
    );
    const configured = Object.values(configuration.components).filter((c) => !c.isBuiltin);
    expect(configured.map((c) => c.name)).toEqual(['C', 'U1', 'I1']);
  });

  it('parses every block that a toolbox offers', () => {
    const unparsed = ALL_ROBOT_PLATFORMS.flatMap((m) => m.programmingBlocks)
      .map((p) => p.blockType)
      .filter((type) => !isParsedBlockType(type));
    expect([...new Set(unparsed)]).toEqual([]);
  });

  const sampleLegacyExportXml = `
<export xmlns="http://de.fhg.iais.roberta.blockly">
  <program>
    <block_set xmlns="http://de.fhg.iais.roberta.blockly" robottype="ev3lejosv1" xmlversion="3.1" description="Test" tags="">
      <instance x="100" y="50">
        <block type="robControls_start" id="start_1" intask="true" deletable="false">
          <field name="DEBUG">FALSE</field>
        </block>
        <block type="robActions_motorDiff_on_for" id="drive_block_42" intask="true">
          <field name="DIRECTION">FOREWARD</field>
          <value name="POWER">
            <block type="math_number" id="num_1" intask="true">
              <field name="NUM">50</field>
            </block>
          </value>
          <value name="DISTANCE">
            <block type="math_number" id="num_2" intask="true">
              <field name="NUM">20</field>
            </block>
          </value>
        </block>
        <block type="robControls_if" id="if_block_99" intask="true">
          <value name="IF0">
            <block type="logic_compare" id="cmp_1" intask="true">
              <field name="OP">LT</field>
              <value name="A">
                <block type="robSensors_ultrasonic_getSample" id="ultra_sensor_77" intask="true">
                  <field name="MODE">DISTANCE</field>
                  <field name="SENSORPORT">4</field>
                </block>
              </value>
              <value name="B">
                <block type="math_number" id="num_3" intask="true">
                  <field name="NUM">15</field>
                </block>
              </value>
            </block>
          </value>
          <statement name="DO0">
            <block type="robActions_motorDiff_stop" id="stop_1" intask="true"></block>
          </statement>
        </block>
      </instance>
    </block_set>
  </program>
  <config>
    <block_set xmlns="http://de.fhg.iais.roberta.blockly" robottype="ev3" xmlversion="3.1">
      <instance x="213" y="213">
        <block type="robBrick_EV3-Brick" id="1" intask="true" deletable="false">
          <field name="WHEEL_DIAMETER">5.6</field>
          <field name="TRACK_WIDTH">18</field>
          <value name="S4">
            <block type="robBrick_ultrasonic" id="5" intask="true"></block>
          </value>
          <value name="MB">
            <block type="robBrick_motor_big" id="6" intask="true">
              <field name="MOTOR_DRIVE">RIGHT</field>
            </block>
          </value>
          <value name="MC">
            <block type="robBrick_motor_big" id="7" intask="true">
              <field name="MOTOR_DRIVE">LEFT</field>
            </block>
          </value>
        </block>
      </instance>
    </block_set>
  </config>
</export>`;

  it('migrates legacy <export> XML into Blockly v11+ workspace JSON, ConfigurationModel, and AST', () => {
    const { programWorkspace, configuration } = migrateLegacyXml(sampleLegacyExportXml);
    expect(programWorkspace.edulabMeta?.robot).toBe('ev3lejosv1');
    expect(configuration.wheelDiameterCm).toBe(5.6);
    expect(configuration.trackWidthCm).toBe(18);
    expect(configuration.components['4']?.componentType).toBe('ULTRASONIC');
    expect(configuration.components['B']?.componentType).toBe('MOTOR');
    expect(configuration.components['C']?.componentType).toBe('MOTOR');

    const startBlock = programWorkspace.blocks.blocks[0];
    expect(startBlock?.type).toBe('robControls_start');
    expect(startBlock?.fields?.DEBUG).toBeUndefined();

    const ast = parseBlocklyWorkspaceToAst(programWorkspace);
    expect(ast.mainStatements).toHaveLength(2);
    expect(ast.mainStatements[0].kind).toBe('DriveActionStmt');
    expect(ast.mainStatements[0].meta.blockId).toBe('drive_block_42');
    expect(ast.mainStatements[1].kind).toBe('IfStmt');

    const validation = validateProgramAgainstConfiguration(ast, configuration);
    expect(validation.valid).toBe(true);
    expect(validation.diagnostics).toHaveLength(0);
  });

  it('keeps blocks in program when configuration removes a sensor/motor and flags exact blockIds during validation', () => {
    const { programWorkspace, configuration } = migrateLegacyXml(sampleLegacyExportXml);
    const ast = parseBlocklyWorkspaceToAst(programWorkspace);

    // User removes Ultrasonic Sensor on port 4 and Left Motor on port C from configuration
    const modifiedConfig = {
      ...configuration,
      components: {
        B: configuration.components['B'],
      },
    };

    const validation = validateProgramAgainstConfiguration(ast, modifiedConfig);
    expect(validation.valid).toBe(false);
    // Blocks in AST are completely preserved
    expect(ast.mainStatements).toHaveLength(2);

    const offendingBlockIds = validation.diagnostics.map((d) => d.blockId);
    expect(offendingBlockIds).toContain('drive_block_42');
    expect(offendingBlockIds).toContain('ultra_sensor_77');
    expect(offendingBlockIds).toContain('stop_1');
  });

  it('reports parameters used outside of their function as errors', () => {
    const varRef = (id: string, name: string) => ({
      type: 'variables_get',
      id,
      fields: { VAR: name },
    });
    const ast = parseBlocklyWorkspaceToAst({
      blocks: {
        languageVersion: 0,
        blocks: [
          {
            type: 'robControls_start',
            id: 'start',
            inputs: {
              ST: {
                block: {
                  type: 'robGlobalVariables_declare',
                  id: 'g',
                  fields: { VAR: 'item', TYPE: 'Number' },
                },
              },
            },
            next: {
              block: {
                type: 'variables_set',
                id: 'set_x_outside',
                fields: { VAR: 'x' },
                inputs: { VALUE: { block: varRef('get_item', 'item') } },
                next: {
                  block: {
                    type: 'variables_set',
                    id: 'set_item',
                    fields: { VAR: 'item' },
                    inputs: { VALUE: { block: varRef('get_x_outside', 'x') } },
                  },
                },
              },
            },
          },
          {
            type: 'robProcedures_defnoreturn',
            id: 'def',
            fields: { NAME: 'doSomething' },
            inputs: {
              ST: {
                block: {
                  type: 'robLocalVariables_declare',
                  id: 'p',
                  fields: { VAR: 'x', TYPE: 'Number' },
                },
              },
              STACK: {
                block: {
                  type: 'variables_set',
                  id: 'set_item_inside',
                  fields: { VAR: 'item' },
                  inputs: { VALUE: { block: varRef('get_x_inside', 'x') } },
                },
              },
            },
          },
        ],
      },
    });
    const { valid, diagnostics } = validateProgramAgainstConfiguration(ast, {
      robot: 'ev3lejosv1',
      components: {},
    });
    expect(valid).toBe(false);
    expect(
      withoutMissingInputs(diagnostics).map((d) => [
        d.severity,
        d.code,
        d.blockId,
        d.messageParams,
      ]),
    ).toEqual([
      ['error', 'VARIABLE_OUT_OF_SCOPE', 'set_x_outside', { name: 'x', function: 'doSomething' }],
      ['error', 'VARIABLE_OUT_OF_SCOPE', 'get_x_outside', { name: 'x', function: 'doSomething' }],
    ]);
  });

  it('reports a conditional return outside of a function', () => {
    const ifReturn = (id: string) => ({
      type: 'robProcedures_ifreturn',
      id,
      inputs: {
        CONDITION: { block: { type: 'logic_boolean', id: `${id}_cond`, fields: { BOOL: 'TRUE' } } },
      },
    });
    const ast = parseBlocklyWorkspaceToAst({
      blocks: {
        languageVersion: 0,
        blocks: [
          { type: 'robControls_start', id: 'start', next: { block: ifReturn('outside') } },
          {
            type: 'robProcedures_defnoreturn',
            id: 'def',
            fields: { NAME: 'doSomething' },
            inputs: { STACK: { block: ifReturn('inside') } },
          },
        ],
      },
    });
    const { diagnostics } = validateProgramAgainstConfiguration(ast, {
      robot: 'ev3lejosv1',
      components: {},
    });
    expect(withoutMissingInputs(diagnostics).map((d) => [d.severity, d.code, d.blockId])).toEqual([
      ['error', 'RETURN_OUTSIDE_FUNCTION', 'outside'],
    ]);
  });

  it('reports break and continue outside of a loop', () => {
    const flow = (id: string, mode: string) => ({
      type: 'controls_flow_statements',
      id,
      fields: { FLOW: mode },
    });
    const ast = parseBlocklyWorkspaceToAst({
      blocks: {
        languageVersion: 0,
        blocks: [
          {
            type: 'robControls_start',
            id: 'start',
            next: {
              block: {
                type: 'robControls_loopForever',
                id: 'loop',
                inputs: {
                  DO: {
                    block: {
                      type: 'robControls_if',
                      id: 'if',
                      inputs: {
                        IF0: {
                          block: { type: 'logic_boolean', id: 'cond', fields: { BOOL: 'TRUE' } },
                        },
                        DO0: { block: flow('in_loop', 'BREAK') },
                      },
                    },
                  },
                },
                next: { block: flow('after_loop', 'CONTINUE') },
              },
            },
          },
          {
            type: 'robProcedures_defnoreturn',
            id: 'def',
            fields: { NAME: 'doSomething' },
            inputs: { STACK: { block: flow('in_function', 'BREAK') } },
          },
        ],
      },
    });
    const { valid, diagnostics } = validateProgramAgainstConfiguration(ast, {
      robot: 'ev3lejosv1',
      components: {},
    });
    expect(valid).toBe(false);
    expect(diagnostics.map((d) => [d.severity, d.code, d.blockId])).toEqual([
      ['error', 'FLOW_CONTROL_OUTSIDE_LOOP', 'in_function'],
      ['error', 'FLOW_CONTROL_OUTSIDE_LOOP', 'after_loop'],
    ]);
  });

  it('skips blocks disabled by the user, but not a break saved as disabled outside a loop', () => {
    const ast = parseBlocklyWorkspaceToAst({
      blocks: {
        languageVersion: 0,
        blocks: [
          {
            type: 'robControls_start',
            id: 'start',
            next: {
              block: {
                type: 'robControls_wait_time',
                id: 'disabled_wait',
                disabledReasons: ['MANUALLY_DISABLED'],
                next: {
                  block: {
                    type: 'controls_flow_statements',
                    id: 'break',
                    fields: { FLOW: 'BREAK' },
                    disabledReasons: ['CONTROL_FLOW_NOT_IN_LOOP'],
                  },
                },
              },
            },
          },
        ],
      },
    });
    expect(ast.mainStatements.map((s) => s.meta.blockId)).toEqual(['break']);
    const { diagnostics } = validateProgramAgainstConfiguration(ast, {
      robot: 'ev3lejosv1',
      components: {},
    });
    expect(diagnostics.map((d) => [d.code, d.blockId])).toEqual([
      ['FLOW_CONTROL_OUTSIDE_LOOP', 'break'],
    ]);
  });

  it('reports calls of functions that are disabled or not defined', () => {
    const call = (id: string, name: string) => ({
      type: 'robProcedures_callnoreturn',
      id,
      extraState: { name, args: [] },
    });
    const ast = parseBlocklyWorkspaceToAst({
      blocks: {
        languageVersion: 0,
        blocks: [
          {
            type: 'robControls_start',
            id: 'start',
            next: {
              block: { ...call('callOff', 'off'), next: { block: call('callNone', 'none') } },
            },
          },
          {
            type: 'robProcedures_defnoreturn',
            id: 'off',
            fields: { NAME: 'off' },
            disabledReasons: ['MANUALLY_DISABLED'],
          },
        ],
      },
    });
    const { diagnostics } = validateProgramAgainstConfiguration(ast, {
      robot: 'ev3lejosv1',
      components: {},
    });
    expect(diagnostics.map((d) => [d.code, d.messageI18nKey, d.blockId])).toEqual([
      ['FUNCTION_UNDEFINED', 'VALIDATION_FUNCTION_DISABLED', 'callOff'],
      ['FUNCTION_UNDEFINED', 'VALIDATION_FUNCTION_UNDEFINED', 'callNone'],
    ]);
  });

  it('reports references to undeclared variables as errors, which block running', () => {
    const change = (id: string, name: string) => ({
      type: 'math_change',
      id,
      fields: { VAR: name },
    });
    const ast = parseBlocklyWorkspaceToAst({
      blocks: {
        languageVersion: 0,
        blocks: [
          {
            type: 'robControls_start',
            id: 'start',
            next: {
              block: {
                type: 'robControls_for',
                id: 'loop',
                fields: { VAR: 'i' },
                inputs: { DO: { block: change('inLoop', 'i') } },
                next: { block: change('afterLoop', 'i') },
              },
            },
          },
        ],
      },
    });
    const { valid, diagnostics } = validateProgramAgainstConfiguration(ast, {
      robot: 'ev3lejosv1',
      components: {},
    });
    expect(
      withoutMissingInputs(diagnostics).map((d) => [
        d.severity,
        d.code,
        d.blockId,
        d.messageParams,
      ]),
    ).toEqual([['error', 'VARIABLE_UNDECLARED', 'afterLoop', { name: 'i' }]]);
    expect(valid).toBe(false);
    expect(diagnostics.every((d) => blocksRobotRun(d) && blocksSimulationRun(d))).toBe(true);
  });

  it('reports a variable reference without a variable', () => {
    const ast = parseBlocklyWorkspaceToAst({
      blocks: {
        languageVersion: 0,
        blocks: [
          {
            type: 'robControls_start',
            id: 'start',
            next: { block: { type: 'math_change', id: 'change', fields: { VAR: '' } } },
          },
        ],
      },
    });
    const { diagnostics } = validateProgramAgainstConfiguration(ast, {
      robot: 'ev3lejosv1',
      components: {},
    });
    expect(withoutMissingInputs(diagnostics).map((d) => [d.severity, d.code, d.blockId])).toEqual([
      ['error', 'VARIABLE_MISSING', 'change'],
    ]);
  });

  it('names the variable of legacy change and append blocks in a field', () => {
    const { programWorkspace } = migrateLegacyXml(`
<block_set xmlns="http://de.fhg.iais.roberta.blockly" robottype="ev3lejosv1" xmlversion="3.1">
  <instance x="0" y="0">
    <block id="start" type="robControls_start"/>
    <block id="change" type="robMath_change">
      <value name="VAR"><block id="get" type="variables_get"><field name="VAR">n</field></block></value>
      <value name="DELTA"><block id="d" type="math_number"><field name="NUM">2</field></block></value>
    </block>
    <block id="append" type="robText_append">
      <value name="VAR"><block id="get2" type="variables_get"><field name="VAR">s</field></block></value>
      <value name="TEXT"><block id="t" type="text"><field name="TEXT">!</field></block></value>
    </block>
  </instance>
</block_set>`);
    const change = programWorkspace.blocks.blocks[0]?.next?.block;
    expect(change?.type).toBe('math_change');
    expect(change?.fields?.VAR).toBe('n');
    expect(Object.keys(change?.inputs ?? {})).toEqual(['DELTA']);

    const append = change?.next?.block;
    expect(append?.type).toBe('robText_append');
    expect(append?.fields?.VAR).toBe('s');
    expect(Object.keys(append?.inputs ?? {})).toEqual(['TEXT']);

    expect(parseBlocklyWorkspaceToAst(programWorkspace).mainStatements).toMatchObject([
      { kind: 'MathChangeStmt', varName: 'n', delta: { kind: 'NumConst' } },
      { kind: 'TextAppendStmt', varName: 's' },
    ]);
  });

  it('stores legacy pin and port fields as connections', () => {
    const arduino = migrateLegacyXml(`
<block_set xmlns="http://de.fhg.iais.roberta.blockly" robottype="uno" xmlversion="3.1">
  <instance x="0" y="0">
    <block id="u" type="robConf_ultrasonic">
      <field name="NAME">U</field><field name="TRIG">7</field><field name="ECHO">6</field>
    </block>
  </instance>
  <instance x="0" y="0">
    <block id="s" type="robConf_servo">
      <field name="NAME">S</field><field name="PULSE">8</field>
    </block>
  </instance>
  <instance x="0" y="0">
    <block id="d" type="robConf_digitalout">
      <field name="NAME">D</field><field name="OUTPUT">2</field>
      <field name="PIN_PULL">PIN_PULL_UP</field>
    </block>
  </instance>
</block_set>`).configuration;
    expect(arduino.components.U?.connections).toEqual({ TRIG: '7', ECHO: '6' });
    expect(arduino.components.S?.connections).toEqual({ PORT: '8' });
    expect(arduino.components.D?.connections).toEqual({ PORT: '2' });
    expect(arduino.components.D?.properties).toEqual({ PIN_PULL: 'PIN_PULL_UP' });

    const calliope = migrateLegacyXml(`
<block_set xmlns="http://de.fhg.iais.roberta.blockly" robottype="calliope" xmlversion="3.1">
  <instance x="0" y="0">
    <block id="k" type="robConf_key"><field name="NAME">A</field><field name="PIN1">A</field></block>
  </instance>
</block_set>`).configuration;
    expect(calliope.components.A?.connections).toEqual({ PORT: 'A' });

    const ev3 = migrateLegacyXml(
      `
<block_set xmlns="http://de.fhg.iais.roberta.blockly" robottype="ev3" xmlversion="3.1">
  <instance x="0" y="0">
    <block id="brick" type="robBrick_EV3-Brick">
      <value name="S1"><block id="t" type="robBrick_touch"/></value>
      <value name="MB"><block id="m" type="robBrick_motor_big"/></value>
    </block>
  </instance>
</block_set>`,
      'ev3dev',
    ).configuration;
    expect(ev3.components['1']?.componentType).toBe('TOUCH');
    expect(ev3.components['1']?.connections).toEqual({ PORT: '1' });
    expect(ev3.components.B?.connections).toEqual({ PORT: 'B' });
  });

  it('generates StackMachine bytecode and Festo Bionics Kit V2 (festobionicv2) ESP32 C++ code', () => {
    const { programWorkspace, configuration } = migrateLegacyXml(sampleLegacyExportXml);
    const ast = parseBlocklyWorkspaceToAst(programWorkspace);
    const bytecode = generateStackMachineBytecode(ast, configuration);
    expect(bytecode.ops.length).toBeGreaterThan(5);
    expect(bytecode.ops.some((op) => op.opc === 'DriveAction')).toBe(true);
    expect(bytecode.ops.some((op) => op.opc === 'GetSample')).toBe(true);

    // Test Festo Bionics Kit V2 C++ codegen (Issue #1753)
    const festoV2Program = {
      ...ast,
      robot: 'festobionicv2' as const,
      mainStatements: [
        {
          kind: 'MotorOnActionStmt' as const,
          meta: { blockId: 'servo_1', blockType: 'robActions_servo_on_for_ardu' },
          port: 'S1',
          speed: {
            kind: 'NumConst' as const,
            meta: { blockId: 'n1', blockType: 'math_number' },
            value: 90,
          },
          isServo: true,
        },
        {
          kind: 'LedOnActionStmt' as const,
          meta: { blockId: 'led_1', blockType: 'actions_rgbLed_on' },
          port: 'R',
          color: {
            kind: 'ColorConst' as const,
            meta: { blockId: 'c1', blockType: 'robColour_picker' },
            hexValue: '#00ff00',
          },
        },
      ],
    };
    const festoV2Config = {
      robot: 'festobionicv2' as const,
      components: {
        S1: {
          id: 's1',
          name: 'S1',
          componentType: 'SERVO',
          isBuiltin: true,
          connections: { PORT: 'S1' },
          properties: {},
        },
        R: {
          id: 'r',
          name: 'R',
          componentType: 'RGBLED',
          isBuiltin: true,
          connections: { PORT: '13' },
          properties: {},
        },
      },
    };

    const cpp = generateTargetSourceCode(
      festoV2Program,
      festoV2Config,
      getRequiredPlatformManifest('festobionicv2'),
    );
    expect(cpp).toContain('Adafruit_NeoPixel _rgbled_R(5, 13, NEO_GRB + NEO_KHZ800);');
    expect(cpp).toContain('pinMode(33, OUTPUT);');
    expect(cpp).toContain('digitalWrite(33, HIGH);');
    expect(cpp).toContain('_servo_S1.attach(14);');
    expect(cpp).toContain('_servo_S1.write(90);');
  });
});
