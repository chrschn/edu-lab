import { getRequiredPlatformManifest } from '@edulab/platforms';
import type { ConfigurationModel, RobotId, StackMachineInstruction } from '@edulab/protocol';
import { C } from '@edulab/protocol';
import { describe, expect, it } from 'vitest';
import type { BlocklyBlockState, BlocklyWorkspaceState } from '../index.js';
import {
  generateCppSource,
  generatePythonSource,
  generateStackMachineBytecode,
  migrateLegacyXml,
  parseBlocklyWorkspaceToAst,
  parseExprBlock,
  stackMachineRobotOnly,
  validateProgramAgainstConfiguration,
} from '../index.js';

/** A legacy Calliope program whose start block runs `statements`, as the legacy lab saved it. */
function legacyProgram(robot: RobotId, statements: string): string {
  return (
    '<export xmlns="http://de.fhg.iais.roberta.blockly"><program>' +
    `<block_set xmlns="http://de.fhg.iais.roberta.blockly" robottype="${robot}" xmlversion="3.1">` +
    '<instance x="0" y="0"><block type="robControls_start" id="start" deletable="false">' +
    '<mutation declare="false"></mutation><field name="DEBUG">FALSE</field>' +
    `<statement name="ST">${statements}</statement></block></instance></block_set></program>` +
    '</export>'
  );
}

const RED = '<block type="mbedColour_picker" id="red"><field name="COLOUR">#ff0000</field></block>';

/** The blocks that the start block of the migrated program runs, in order. */
function migratedStatements(xml: string, robot: RobotId): BlocklyBlockState[] {
  const { programWorkspace } = migrateLegacyXml(xml, robot);
  const start = programWorkspace.blocks?.blocks?.[0];
  const statements: BlocklyBlockState[] = [];
  // Legacy statements stay in the start block's `ST` input.
  for (let block = start?.inputs?.ST?.block; block; block = block.next?.block) {
    statements.push(block);
  }
  return statements;
}

/** A workspace whose start block runs `statements`, in order. */
function startingWith(statements: BlocklyBlockState[]): BlocklyWorkspaceState {
  const chain = statements.reduceRight<BlocklyBlockState | undefined>(
    (next, block, i) => ({
      ...block,
      id: `${block.id}${i}`,
      ...(next ? { next: { block: next } } : {}),
    }),
    undefined,
  );
  const start: BlocklyBlockState = { type: 'robControls_start', id: 'start' };
  return {
    blocks: { languageVersion: 0, blocks: [chain ? { ...start, next: { block: chain } } : start] },
  };
}

/** The bytecode of `statements` of the Blockly workspace, on `robot` in its standard configuration. */
function bytecode(robot: RobotId, statements: BlocklyBlockState[]): StackMachineInstruction[] {
  const manifest = getRequiredPlatformManifest(robot);
  const program = parseBlocklyWorkspaceToAst(startingWith(statements), manifest.id);
  return generateStackMachineBytecode(program, manifest.presetConfigurations[0].configuration).ops;
}

/** A statement that shows the reading of the sensor `block` as text. */
const showing = (block: BlocklyBlockState): BlocklyBlockState => ({
  type: 'robActions_display_text',
  id: 'show',
  fields: { TYPE: 'TEXT' },
  inputs: { OUT: { block } },
});

describe('Calliope blocks', () => {
  it('migrates the legacy RGB LED blocks with their colour and LED', () => {
    const [classic] = migratedStatements(
      legacyProgram(
        'calliope2017NoBlue',
        `<block type="actions_rgbLed_hidden_on_calliope" id="on"><value name="COLOUR">${RED}</value></block>`,
      ),
      'calliope2017NoBlue',
    );
    expect(classic.type).toBe('robActions_led_on');
    expect(classic.fields?.ACTORPORT).toBe('_R');
    expect(classic.inputs?.COLOR?.block?.type).toBe('robColour_picker');

    const [v3] = migratedStatements(
      legacyProgram(
        'calliopev3',
        '<block type="actions_rgbLeds_hidden_off_calliopev3" id="off"><field name="SLOT">2</field></block>',
      ),
      'calliopev3',
    );
    expect(v3.type).toBe('robActions_led_off');
    expect(v3.fields?.SLOT).toBe('2');
  });

  it('migrates the legacy mbed blocks to the common ones', () => {
    const types = migratedStatements(
      legacyProgram(
        'calliope2017NoBlue',
        '<block type="mbedActions_display_clear" id="clear"></block>' +
          '<block type="mbedSensors_timer_reset" id="timer"></block>' +
          '<block type="robActions_NNstep" id="nn"></block>',
      ),
      'calliope2017NoBlue',
    ).map((block) => block.type);
    expect(types).toEqual([
      'robActions_display_clear',
      'robSensors_timer_reset',
      'robActions_nnstep',
    ]);
  });

  it('lights single LEDs of the V3 in the simulation', () => {
    const ops = bytecode('calliopev3', [
      {
        type: 'robActions_led_on',
        id: 'on',
        fields: { ACTORPORT: '_R', SLOT: '1' },
        inputs: {
          COLOUR: { block: { type: 'robColour_picker', id: 'c', fields: { COLOUR: '#ff0000' } } },
        },
      },
    ]);
    expect(ops).toContainEqual(
      expect.objectContaining({ opc: C.RGBLED_ON_ACTION, [C.PORT]: '_R', [C.SLOT]: '1' }),
    );
  });

  it('reads sensors without a mode field in the mode the simulation provides', () => {
    const mode = (type: string) => {
      const expr = parseExprBlock({ type, id: 'sensor', fields: { SENSORPORT: '1' } });
      return expr.kind === 'SensorExpr' ? expr.mode : undefined;
    };
    expect(mode('robSensors_touch_getSample')).toBe('PRESSED');
    expect(mode('robSensors_compass_getSample')).toBe('ANGLE');
    expect(mode('robSensors_light_getSample')).toBe('VALUE');
  });

  it('reads touched pins and the position in the simulation', () => {
    const ops = bytecode('calliope2017NoBlue', [
      showing({
        type: 'robSensors_pintouch_getSample',
        id: 'touch',
        fields: { SENSORPORT: '2' },
      }),
      showing({ type: 'robSensors_gesture_getSample', id: 'gesture', fields: { MODE: 'FACE_UP' } }),
    ]);
    expect(ops).toContainEqual(
      expect.objectContaining({
        opc: C.GET_SAMPLE,
        [C.SENSOR_TYPE]: 'pintouch',
        [C.SENSOR_MODE]: 'pressed',
        [C.PORT]: '2',
      }),
    );
    expect(ops).toContainEqual(
      expect.objectContaining({ [C.SENSOR_TYPE]: 'gesture', [C.SENSOR_MODE]: 'face_up' }),
    );
  });

  it('needs a pin sensor to read a pin, but none to touch one', () => {
    const manifest = getRequiredPlatformManifest('calliope2017NoBlue');
    const standard = manifest.presetConfigurations[0].configuration;
    const program = parseBlocklyWorkspaceToAst(
      startingWith([
        showing({
          type: 'robSensors_pintouch_getSample',
          id: 'touch',
          fields: { SENSORPORT: '0' },
        }),
        showing({
          type: 'robSensors_pin_getSample',
          id: 'pin',
          fields: { MODE: 'ANALOG', SENSORPORT: 'S1' },
        }),
      ]),
      manifest.id,
    );
    const missing = (config: ConfigurationModel) =>
      validateProgramAgainstConfiguration(program, config, manifest)
        .diagnostics.filter((d) => d.code === 'MISSING_CONFIG_COMPONENT')
        .map((d) => d.blockId);
    expect(missing(standard)).toEqual(['pin']);
    const withSensor: ConfigurationModel = {
      ...standard,
      components: {
        ...standard.components,
        S1: {
          id: 'S1',
          name: 'S1',
          componentType: 'ANALOGOUT',
          isBuiltin: false,
          connections: { PORT: '1' },
          properties: {},
        },
      },
    };
    expect(missing(withSensor)).toEqual([]);
  });

  it('times pin pulses on the board only', () => {
    expect(
      stackMachineRobotOnly({
        kind: 'PinReadExpr',
        meta: { blockId: 'pin', blockType: 'robSensors_pin_getSample' },
        pin: 'S1',
        mode: 'PULSEHIGH',
      }),
    ).toBe('pin-pulse');
  });

  it('generates the legacy C++ and MicroPython for pins and gestures', () => {
    const configuration: ConfigurationModel = {
      robot: 'calliope2017NoBlue',
      components: {
        S1: {
          id: 'S1',
          name: 'S1',
          componentType: 'ANALOGOUT',
          isBuiltin: false,
          connections: { PORT: '1' },
          properties: {},
        },
      },
    };
    const program = parseBlocklyWorkspaceToAst(
      startingWith([
        showing({
          type: 'robSensors_pintouch_getSample',
          id: 'touch',
          fields: { SENSORPORT: '0' },
        }),
        showing({ type: 'robSensors_gesture_getSample', id: 'gesture', fields: { MODE: 'UP' } }),
        showing({
          type: 'robSensors_pin_getSample',
          id: 'pin',
          fields: { MODE: 'ANALOG', SENSORPORT: 'S1' },
        }),
      ]),
      'calliope2017NoBlue',
    );
    const cpp = generateCppSource(
      program,
      configuration,
      getRequiredPlatformManifest('calliope2017NoBlue').codegen,
    );
    expect(cpp).toContain('_uBit.io.P12.isTouched()');
    expect(cpp).toContain('MICROBIT_ACCELEROMETER_EVT_TILT_UP');
    expect(cpp).toContain('_uBit.io.P0.getAnalogValue()');

    const python = generatePythonSource(
      { ...program, robot: 'calliopev3' },
      { ...configuration, robot: 'calliopev3' },
      getRequiredPlatformManifest('calliopev3').codegen,
    );
    expect(python).toContain('pin0.is_touched()');
    expect(python).toContain('("up" == accelerometer.current_gesture())');
    expect(python).toContain('pin1.read_analog()');
  });

  it('keeps the legacy logo touch and front button blocks, and reads them as before', () => {
    const types = migratedStatements(
      legacyProgram(
        'calliopev3',
        '<block type="mbedActions_display_text" id="a"><field name="TYPE">TEXT</field>' +
          '<value name="OUT"><block type="robSensors_logotouch_getSample" id="logo">' +
          '<mutation mode="PRESSED"></mutation><field name="SENSORPORT">L</field></block></value>' +
          '</block>',
      ),
      'calliopev3',
    ).map((block) => block.inputs?.OUT?.block?.type);
    expect(types).toEqual(['robSensors_logotouch_getSample']);

    const program = parseBlocklyWorkspaceToAst(
      startingWith([
        showing({ type: 'robSensors_logotouch_getSample', id: 'logo' }),
        showing({ type: 'robSensors_keyc_getSample', id: 'bumper', fields: { SENSORPORT: 'K_L' } }),
      ]),
      'calliopev3',
    );
    const exprs = program.mainStatements.flatMap((s) =>
      s.kind === 'DisplayTextActionStmt' && s.text.kind === 'SensorExpr' ? [s.text] : [],
    );
    expect(exprs.map((e) => [e.sensorType, e.mode, e.port])).toEqual([
      ['TOUCH', 'PRESSED', 'LOGO'],
      ['KEYS', 'PRESSED', 'K_L'],
    ]);
  });

  it('reads the built-in sensors without a port', () => {
    const manifest = getRequiredPlatformManifest('calliope2017NoBlue');
    const program = parseBlocklyWorkspaceToAst(
      startingWith(
        [
          'robSensors_light_getSample',
          'robSensors_temperature_getSample',
          'robSensors_sound_getSample',
          'robSensors_compass_getSample',
        ].map((type, i) => showing({ type, id: `s${i}` })),
      ),
      manifest.id,
    );
    const config = manifest.presetConfigurations[0].configuration;
    expect(validateProgramAgainstConfiguration(program, config, manifest).diagnostics).toEqual([]);
    const cpp = generateCppSource(program, config, manifest.codegen);
    expect(cpp).toContain('_uBit.display.readLightLevel()');
    expect(cpp).toContain('_uBit.thermometer.getTemperature()');
    expect(cpp).toContain('_uBit.io.P21.getMicrophoneValue()');
    expect(cpp).toContain('_uBit.compass.heading()');
  });

  it('reads the tilt of the gyro as pitch and roll', () => {
    const gyro = (slot: string) =>
      showing({ type: 'robSensors_gyro_getSample', id: `gyro${slot}`, fields: { SLOT: slot } });
    const program = parseBlocklyWorkspaceToAst(
      startingWith([gyro('X'), gyro('Y')]),
      'calliope2017NoBlue',
    );
    const configOf = (robot: RobotId) =>
      getRequiredPlatformManifest(robot).presetConfigurations[0].configuration;
    const cpp = generateCppSource(
      program,
      configOf('calliope2017NoBlue'),
      getRequiredPlatformManifest('calliope2017NoBlue').codegen,
    );
    expect(cpp).toContain('_uBit.accelerometer.getPitch()');
    expect(cpp).toContain('_uBit.accelerometer.getRoll()');

    const python = generatePythonSource(
      { ...program, robot: 'calliopev3' },
      configOf('calliopev3'),
      getRequiredPlatformManifest('calliopev3').codegen,
    );
    expect(python).toContain('def _getRotation(dim):');
    expect(python).toContain('_getRotation("pitch")');
    expect(python).toContain('_getRotation("roll")');

    const ops = bytecode('calliope2017NoBlue', [gyro('Y')]);
    expect(ops).toContainEqual(
      expect.objectContaining({
        opc: C.GET_SAMPLE,
        [C.SENSOR_TYPE]: 'gyro',
        [C.SENSOR_MODE]: 'angle',
        [C.SLOT]: 'Y',
      }),
    );
  });
});
