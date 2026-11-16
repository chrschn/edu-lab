import type { RobotId, RobotPluginManifest } from '@edulab/protocol';
import { getRequiredPlatformManifest } from '@edulab/platforms';
import { describe, expect, it } from 'vitest';
import type { NepoExpr, NepoProgram, NepoStmt } from '../index.js';
import { generatePythonSource, validateProgramAgainstConfiguration } from '../index.js';

const meta = (blockId: string) => ({ blockId, blockType: 'test' });
const num = (value: number): NepoExpr => ({ kind: 'NumConst', meta: meta('n'), value });
const str = (value: string): NepoExpr => ({ kind: 'StringConst', meta: meta('s'), value });
const list = (): NepoExpr => ({ kind: 'VarRef', meta: meta('l'), name: 'l' });

const program = (
  robot: RobotId,
  mainStatements: NepoStmt[],
  extra: Partial<NepoProgram> = {},
): NepoProgram => ({
  robot,
  startMeta: meta('start'),
  globalVariables: [],
  methods: [],
  mainStatements,
  ...extra,
});

/** Python code of the main statements, for a robot whose configuration has the given components. */
function python(
  robot: RobotId,
  statements: NepoStmt[],
  components: Record<string, Record<string, string>> = {},
) {
  const config = {
    robot,
    components: Object.fromEntries(
      Object.entries(components).map(([name, connections]) => [
        name,
        { id: name, name, componentType: 'X', isBuiltin: false, connections, properties: {} },
      ]),
    ),
  };
  return generatePythonSource(
    program(robot, statements),
    config,
    getRequiredPlatformManifest(robot).codegen,
  );
}

const timerReset = (sensorType: 'TIMER' | 'GYRO' | 'ENCODER', port = '1'): NepoStmt => ({
  kind: 'SensorResetStmt',
  meta: meta('reset'),
  sensorType,
  port,
});
const playFile = (fileName: string): NepoStmt => ({
  kind: 'PlayFileActionStmt',
  meta: meta('play'),
  fileName,
});

describe('Python generator', () => {
  it('sets, inserts, removes, and gets list items', () => {
    const code = python('microbit', [
      {
        kind: 'ListSetIndexStmt',
        meta: meta('a'),
        op: 'SET',
        position: 'FROM_END',
        list: list(),
        index: num(1),
        value: num(5),
      },
      {
        kind: 'ListSetIndexStmt',
        meta: meta('b'),
        op: 'INSERT',
        position: 'LAST',
        list: list(),
        value: num(6),
      },
      { kind: 'ListSetIndexStmt', meta: meta('c'), op: 'REMOVE', position: 'FIRST', list: list() },
      {
        kind: 'AssignStmt',
        meta: meta('d'),
        varName: 'x',
        expr: {
          kind: 'ListGetIndexExpr',
          meta: meta('e'),
          op: 'GET_REMOVE',
          position: 'LAST',
          list: list(),
        },
      },
    ]);
    expect(code).toContain('l[-1 - 1] = 5');
    expect(code).toContain('l.append(6)');
    expect(code).toContain('l.pop(0)');
    expect(code).toContain('x = l.pop(-1)');
  });

  it('generates robot-specific statements', () => {
    expect(python('microbit', [timerReset('TIMER')])).toContain('timer1 = running_time()');
    expect(python('spikePybricks', [timerReset('GYRO')])).toContain('hub.imu.reset_heading(0)');
    expect(python('spike', [timerReset('ENCODER', 'M')], { M: { PORT: 'A' } })).toContain(
      'motorA.set_degrees_counted(0)',
    );
    expect(python('ev3dev', [timerReset('ENCODER', 'B')])).toContain("hal.resetMotorTacho('B')");
    expect(python('microbitv2', [playFile('HAPPY')])).toContain('audio.play(Sound.HAPPY)');
    expect(python('joycar', [playFile('NYAN')])).toContain('music.play(music.NYAN, pin16)');
    expect(python('edisonv2', [playFile('1')])).toContain(
      '___soundfile2 = Ed.TuneString(7, "g8e8c8z")',
    );
    expect(
      python('calliopev3', [{ kind: 'SetVolumeActionStmt', meta: meta('v'), volume: num(50) }]),
    ).toContain('set_volume(int(2.55 * 50))');
    expect(
      python('ev3dev', [{ kind: 'SayTextActionStmt', meta: meta('say'), text: str('hi') }]),
    ).toContain('hal.sayText("hi")');
    expect(
      python('ev3dev', [
        {
          kind: 'StatusLightActionStmt',
          meta: meta('light'),
          port: 'L',
          mode: 'FLASH',
          color: 'RED',
        },
      ]),
    ).toContain("hal.ledOn('red', 'flash')");
    expect(
      python(
        'calliopev3',
        [
          {
            kind: 'PinWriteActionStmt',
            meta: meta('pin'),
            pin: 'P',
            mode: 'ANALOG',
            value: num(7),
          },
        ],
        {
          P: { PORT: 'C16' },
        },
      ),
    ).toContain('pin_A1_RX.write_analog(7)');
  });

  it('includes the Robotino helper functions a statement uses', () => {
    const code = python('robotino', [
      {
        kind: 'OmniDriveActionStmt',
        meta: meta('drive'),
        xSpeed: num(10),
        ySpeed: num(0),
        distance: num(20),
      },
    ]);
    expect(code).toContain('driveForDistance(RV, 10, 0, 20)');
    // With the helpers it calls, defined before the program.
    for (const helper of ['def driveForDistance', 'def driveToPosition', 'def isBumped']) {
      expect(code.indexOf(helper)).toBeGreaterThan(-1);
      expect(code.indexOf(helper)).toBeLessThan(code.indexOf('driveForDistance(RV, 10'));
    }
  });

  it('generates the neural network with weights, biases, and activation', () => {
    const code = generatePythonSource(
      program(
        'ev3dev',
        [
          {
            kind: 'NnSetWeightStmt',
            meta: meta('w'),
            fromNeuron: 'i1',
            toNeuron: 'o1',
            value: num(2),
          },
          { kind: 'NnSetBiasStmt', meta: meta('b'), neuronName: 'o1', value: num(1) },
          { kind: 'NnStepStmt', meta: meta('step') },
        ],
        {
          neuralNetwork: {
            inputs: ['i1'],
            outputs: ['o1'],
            networkShape: [],
            weights: [[[0.5]], [[]]],
            biases: [[0], [0.25]],
            learningRate: 0,
            regularizationRate: 0,
            noise: 0,
            batchSize: 0,
            discretize: false,
            percTrainData: 0,
            activationKey: 'relu',
            numHiddenLayers: 0,
          },
        },
      ),
      { robot: 'ev3dev', components: {} },
      getRequiredPlatformManifest('ev3dev').codegen,
    );
    expect(code).toContain('____w_i1_o1 = 0.5');
    expect(code).toContain('____b_o1 = 0.25');
    expect(code).toContain('    ____o1 = ____b_o1 + ____i1 * ____w_i1_o1');
    expect(code).toContain('    ____o1 = max(0, ____o1)');
    expect(code).toContain('____w_i1_o1 = 2');
    expect(code).toContain('____nnStep()');
  });

  it('checks for prime numbers with a helper function', () => {
    const code = python('microbit', [
      {
        kind: 'AssignStmt',
        meta: meta('set'),
        varName: 'p',
        expr: { kind: 'MathPropExpr', meta: meta('prime'), prop: 'PRIME', arg1: num(7) },
      },
    ]);
    expect(code).toContain('p = _isPrime(7)');
    expect(code.indexOf('def _isPrime(number):')).toBeGreaterThan(-1);
    expect(code.indexOf('def _isPrime(number):')).toBeLessThan(code.indexOf('p = _isPrime(7)'));
  });

  it('fills the code templates of MakeCode extension statements', () => {
    const code = python('microbit', [
      {
        kind: 'CustomExtensionStmt',
        meta: meta('ext'),
        extensionId: 'pxt',
        symbol: 'motors.run',
        args: { speed: num(40), dir: 'Direction.Forward' },
        codeTemplate: { python: 'motors.run(${speed}, ${dir})' },
      },
    ]);
    expect(code).toContain('motors.run(40, Direction.Forward)');
  });
});

describe('Python blocks only some robots support', () => {
  const unsupported = (robot: RobotId, statements: NepoStmt[]) => {
    const manifest = {
      id: robot,
      displayName: robot,
      targetLanguage: 'python',
      codegen: getRequiredPlatformManifest(robot).codegen,
      hasSimulation: false,
      configurationStyle: 'new-visual',
      configBlocks: [],
    } as unknown as RobotPluginManifest;
    return validateProgramAgainstConfiguration(
      program(robot, statements),
      { robot, components: {} },
      manifest,
    )
      .diagnostics.filter((d) => d.code === 'UNSUPPORTED_ON_ROBOT')
      .map((d) => d.blockId);
  };

  it('are reported for the other robots', () => {
    const say: NepoStmt = { kind: 'SayTextActionStmt', meta: meta('say'), text: str('hi') };
    expect(unsupported('ev3dev', [say])).toEqual([]);
    expect(unsupported('microbit', [say])).toEqual(['say']);
    expect(unsupported('microbit', [timerReset('TIMER')])).toEqual([]);
    expect(unsupported('microbit', [timerReset('GYRO')])).toEqual(['reset']);
    // The micro:bit V1 has no sound expressions.
    expect(unsupported('microbitv2', [playFile('HAPPY')])).toEqual([]);
    expect(unsupported('microbit', [playFile('HAPPY')])).toEqual(['play']);
  });
});
