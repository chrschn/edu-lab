import type { BlocklyWorkspaceState } from '@edulab/core-ast';
import {
  filterToolboxPlacements,
  generateStackMachineBytecode,
  parseBlocklyWorkspaceToAst,
} from '@edulab/core-ast';
import { getRequiredPlatformManifest } from '@edulab/platforms';
import { SimulationScene, StackMachineInterpreter } from '@edulab/simulator';
import { describe, expect, it } from 'vitest';

interface Block {
  type: string;
  fields?: Record<string, unknown>;
  inputs?: Record<string, { block: Block }>;
  extraState?: unknown;
}

const num = (value: number): Block => ({ type: 'math_number', fields: { NUM: value } });
const text = (value: string): Block => ({ type: 'text', fields: { TEXT: value } });
const get = (name: string): Block => ({ type: 'variables_get', fields: { VAR: name } });
const set = (name: string, value: Block): Block => ({
  type: 'variables_set',
  fields: { VAR: name },
  inputs: { VALUE: { block: value } },
});
const list = (...items: Block[]): Block => ({
  type: 'robLists_create_with',
  extraState: { itemCount: items.length },
  inputs: Object.fromEntries(items.map((b, i) => [`ADD${i}`, { block: b }])),
});
const inputs = (entries: Record<string, Block>) =>
  Object.fromEntries(Object.entries(entries).map(([k, b]) => [k, { block: b }]));

/** Compiles the statements, chained after the start block, to stack-machine bytecode. */
function compile(statements: Block[]) {
  const chain = statements.reduceRight<Block | undefined>(
    (next, block) => ({ ...block, ...(next ? { next: { block: next } } : {}) }),
    undefined,
  );
  const workspace = {
    blocks: {
      languageVersion: 0,
      blocks: [{ type: 'robControls_start', ...(chain ? { next: { block: chain } } : {}) }],
    },
  };
  // The fixtures leave out block IDs, which the parser does not need.
  const ast = parseBlocklyWorkspaceToAst(workspace as unknown as BlocklyWorkspaceState);
  return generateStackMachineBytecode(ast);
}

/** Runs the statements in the simulation; `prepare` may preset the hardware state. */
function simulate(statements: Block[], prepare?: (interpreter: StackMachineInterpreter) => void) {
  const interpreter = new StackMachineInterpreter(compile(statements));
  prepare?.(interpreter);
  interpreter.stepFrame(0, 10_000);
  expect(interpreter.isTerminated()).toBe(true);
  return interpreter;
}

describe('simulation of', () => {
  it('math functions, constants, properties, and colours', () => {
    const sim = simulate([
      set('sin', { type: 'math_trig', fields: { OP: 'SIN' }, inputs: inputs({ NUM: num(30) }) }),
      set('asin', { type: 'math_trig', fields: { OP: 'ASIN' }, inputs: inputs({ NUM: num(0.5) }) }),
      set('pi', { type: 'math_constant', fields: { CONSTANT: 'PI' } }),
      set('divisible', {
        type: 'math_number_property',
        fields: { PROPERTY: 'DIVISIBLE_BY' },
        inputs: inputs({ NUMBER_TO_CHECK: num(10), DIVISOR: num(5) }),
      }),
      set('prime', {
        type: 'math_number_property',
        fields: { PROPERTY: 'PRIME' },
        inputs: inputs({ NUMBER_TO_CHECK: num(9) }),
      }),
      set('constrained', {
        type: 'math_constrain',
        inputs: inputs({ VALUE: num(15), LOW: num(0), HIGH: num(10) }),
      }),
      set('median', {
        type: 'math_on_list',
        fields: { OP: 'MEDIAN' },
        inputs: inputs({ LIST: list(num(3), num(1), num(2)) }),
      }),
      set('sum', {
        type: 'math_on_list',
        fields: { OP: 'SUM' },
        inputs: inputs({ LIST: list(num(3), num(1), num(2)) }),
      }),
      set('rgb', {
        type: 'robColour_rgb',
        inputs: inputs({ RED: num(255), GREEN: num(0), BLUE: num(16) }),
      }),
    ]);
    expect(sim.getVariable('sin')).toBeCloseTo(0.5);
    expect(sim.getVariable('asin')).toBeCloseTo(30);
    expect(sim.getVariable('pi')).toBe(Math.PI);
    expect(sim.getVariable('divisible')).toBe(true);
    expect(sim.getVariable('prime')).toBe(false);
    expect(sim.getVariable('constrained')).toBe(10);
    expect(sim.getVariable('median')).toBe(2);
    expect(sim.getVariable('sum')).toBe(6);
    expect(sim.getVariable('rgb')).toBe('#ff0010');
  });

  it('type casts between numbers, texts and characters', () => {
    const sim = simulate([
      set('str', { type: 'math_cast_toString', inputs: inputs({ VALUE: num(12.5) }) }),
      set('char', { type: 'math_cast_toChar', inputs: inputs({ VALUE: num(65) }) }),
      set('number', { type: 'text_cast_string_toNumber', inputs: inputs({ VALUE: text('42.5') }) }),
      set('code', {
        type: 'text_cast_char_toNumber',
        inputs: inputs({ VALUE: text('abc'), AT: num(1) }),
      }),
    ]);
    expect(sim.getVariable('str')).toBe('12.5');
    expect(sim.getVariable('char')).toBe('A');
    expect(sim.getVariable('number')).toBe(42.5);
    expect(sim.getVariable('code')).toBe(98);
  });

  it('offers the type casts in the expert tier of the robots that have them', () => {
    const casts = [
      'math_cast_toString',
      'math_cast_toChar',
      'text_cast_string_toNumber',
      'text_cast_char_toNumber',
    ];
    const toolbox = (robot: string, tier: 'beginner' | 'expert') => {
      const manifest = getRequiredPlatformManifest(robot);
      const config = manifest.presetConfigurations[0].configuration;
      return filterToolboxPlacements(manifest, config, tier).map((p) => p.blockType);
    };
    for (const robot of ['ev3lejosv1', 'ev3dev', 'microbit', 'calliope2017', 'spike', 'rcj']) {
      expect(toolbox(robot, 'expert')).toEqual(expect.arrayContaining(casts));
      expect(toolbox(robot, 'beginner')).not.toContain('math_cast_toString');
    }
    for (const robot of ['uno', 'wedo', 'edisonv2', 'thymio']) {
      expect(toolbox(robot, 'expert')).not.toContain('math_cast_toString');
    }
  });

  it('list operations and appending text', () => {
    const setIndex = (mode: string, where: string, extra: Record<string, Block>): Block => ({
      type: 'robLists_setIndex',
      fields: { MODE: mode, WHERE: where },
      inputs: inputs({ LIST: get('l'), ...extra }),
    });
    const sim = simulate([
      set('l', list(num(1), num(2), num(3))),
      setIndex('INSERT', 'FIRST', { TO: num(0) }),
      setIndex('SET', 'LAST', { TO: num(9) }),
      setIndex('REMOVE', 'FROM_START', { AT: num(1) }),
      set('removed', {
        type: 'robLists_getIndex',
        fields: { MODE: 'GET_REMOVE', WHERE: 'FROM_END' },
        inputs: inputs({ VALUE: get('l'), AT: num(0) }),
      }),
      set('index', {
        type: 'robLists_indexOf',
        fields: { END: 'FIRST' },
        inputs: inputs({ VALUE: get('l'), FIND: num(2) }),
      }),
      set('length', { type: 'robLists_length', inputs: inputs({ VALUE: get('l') }) }),
      set('empty', { type: 'robLists_isEmpty', inputs: inputs({ VALUE: get('l') }) }),
      set('repeated', {
        type: 'robLists_repeat',
        inputs: inputs({ ITEM: text('x'), NUM: num(3) }),
      }),
      set('s', text('a')),
      { type: 'robText_append', fields: { VAR: 's' }, inputs: inputs({ TEXT: text('b') }) },
    ]);
    expect(sim.getVariable('l')).toEqual([0, 2]);
    expect(sim.getVariable('removed')).toBe(9);
    expect(sim.getVariable('index')).toBe(1);
    expect(sim.getVariable('length')).toBe(2);
    expect(sim.getVariable('empty')).toBe(false);
    expect(sim.getVariable('repeated')).toEqual(['x', 'x', 'x']);
    expect(sim.getVariable('s')).toBe('ab');
  });

  it('sound, speech, pins, and the brick light', () => {
    const sim = simulate([
      { type: 'robActions_play_file', fields: { FILE: '2' } },
      { type: 'robActions_play_setVolume', inputs: inputs({ VOLUME: num(120) }) },
      { type: 'robActions_sayText', inputs: inputs({ OUT: text('hi') }) },
      {
        type: 'robActions_write_pin',
        fields: { VALUETYPE: 'ANALOG', PIN: '5' },
        inputs: inputs({ VALUE: num(7) }),
      },
      { type: 'robActions_brickLight_on', fields: { COLOUR: 'ORANGE', MODE: 'ON' } },
    ]);
    const actions = sim.hardwareState.actions;
    expect(actions.playFile).toBe('2');
    expect(actions.volume).toBe(100);
    expect(actions.sayText).toEqual({ text: 'hi', speed: 30, pitch: 50 });
    expect(actions.pins['5']).toBe(7);
    expect(actions.leds['_L']).toEqual({ mode: 'on', color: 'orange' });
  });

  it('the EV3 brick light blocks', () => {
    const leds = (blocks: Block[]) => simulate(blocks).hardwareState.actions.leds;
    expect(
      leds([{ type: 'robActions_brickLight_on', fields: { COLOUR: 'RED', MODE: 'DOUBLE_FLASH' } }])[
        '_L'
      ],
    ).toEqual({ mode: 'double_flash', color: 'red' });
    expect(leds([{ type: 'robActions_brickLight_off', fields: { MODE: 'RESET' } }])['_L']).toEqual({
      mode: 'reset',
      color: 'green',
    });
    expect(leds([{ type: 'robActions_brickLight_off', fields: { MODE: 'OFF' } }])['_L']?.mode).toBe(
      'off',
    );

    // Only the EV3 offers them, instead of the generic LED blocks
    const toolbox = (robot: string) => {
      const manifest = getRequiredPlatformManifest(robot);
      const config = manifest.presetConfigurations[0].configuration;
      return filterToolboxPlacements(manifest, config, 'beginner').map((p) => p.blockType);
    };
    expect(toolbox('ev3lejosv1')).toEqual(
      expect.arrayContaining(['robActions_brickLight_on', 'robActions_brickLight_off']),
    );
    expect(toolbox('ev3lejosv1')).not.toContain('robActions_led_on');
    // Also robots with a fixed configuration offer only blocks for their components
    for (const robot of ['calliope2017NoBlue', 'bob3', 'rob3rta', 'edisonv2', 'thymio']) {
      expect(toolbox(robot)).not.toContain('robActions_brickLight_on');
    }
    expect(toolbox('bob3')).toEqual(
      expect.arrayContaining(['robSensors_infrared_getSample', 'robSensors_touch_getSample']),
    );
    expect(toolbox('bob3')).not.toContain('robSensors_ultrasonic_getSample');
  });

  it('sensor resets', () => {
    const gyro: Block = {
      type: 'robSensors_gyro_getSample',
      fields: { MODE: 'ANGLE', SENSORPORT: '2' },
    };
    const sim = simulate(
      [
        set('before', gyro),
        { type: 'robSensors_gyro_reset', fields: { SENSORPORT: '2' } },
        set('after', gyro),
      ],
      (interpreter) => {
        interpreter.hardwareState.sensors['NO_PORT'] = { gyro: { values: { angle: 90, rate: 0 } } };
      },
    );
    expect(sim.getVariable('before')).toBe(90);
    expect(sim.getVariable('after')).toBe(0);
  });

  it('driving and steering backward', () => {
    const ev3 = getRequiredPlatformManifest('ev3lejosv1');
    const scene = new SimulationScene();
    const robot = scene.addRobot({
      manifest: ev3,
      configuration: ev3.presetConfigurations[0].configuration,
      bytecode: compile([
        {
          type: 'robActions_motorDiff_on_for',
          fields: { DIRECTION: 'BACKWARD' },
          inputs: inputs({ POWER: num(30), DISTANCE: num(10) }),
        },
        {
          type: 'robActions_motorDiff_curve_for',
          fields: { DIRECTION: 'BACKWARD' },
          inputs: inputs({ POWER_LEFT: num(40), POWER_RIGHT: num(40), DISTANCE: num(10) }),
        },
      ]),
      initialPose: { x: 160, y: 100, thetaRad: 0 },
    });
    for (let frame = 0; frame < 1000 && !scene.isProgramFinished(); frame++)
      scene.step(1 / 60, frame * 17);
    expect(scene.isProgramFinished()).toBe(true);
    expect(robot.pose.x - 160).toBeCloseTo(-20, 5);
  });

  it('odometry and resetting single odometry values', () => {
    const odometry = (slot: string): Block => ({
      type: 'robSensors_odometry_getSample',
      fields: { MODE: 'VALUE', SLOT: slot, SENSORPORT: '_OD' },
    });
    const ev3 = getRequiredPlatformManifest('ev3lejosv1');
    const scene = new SimulationScene();
    const robot = scene.addRobot({
      manifest: ev3,
      configuration: ev3.presetConfigurations[0].configuration,
      bytecode: compile([
        {
          type: 'robActions_motorDiff_on_for',
          fields: { DIRECTION: 'FOREWARD' },
          inputs: inputs({ POWER: num(30), DISTANCE: num(20) }),
        },
        {
          type: 'robActions_motorDiff_turn_for',
          fields: { DIRECTION: 'RIGHT' },
          inputs: inputs({ POWER: num(30), DEGREE: num(90) }),
        },
        { type: 'robSensors_odometry_reset', fields: { SLOT: 'THETA', SENSORPORT: '_OD' } },
        set('x', odometry('X')),
        set('theta', odometry('THETA')),
      ]),
      initialPose: { x: 120, y: 100, thetaRad: 0 },
    });
    for (let frame = 0; frame < 1000 && !scene.isProgramFinished(); frame++)
      scene.step(1 / 60, frame * 17);
    expect(scene.isProgramFinished()).toBe(true);
    expect(robot.interpreter.getVariable('x')).toBeCloseTo(20, 5);
    expect(robot.interpreter.getVariable('theta')).toBeCloseTo(0, 5);
  });
});
