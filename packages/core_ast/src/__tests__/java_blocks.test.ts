import type { RobotPluginManifest } from '@edulab/protocol';
import { getRequiredPlatformManifest } from '@edulab/platforms';
import { describe, expect, it } from 'vitest';
import type { NepoExpr, NepoProgram, NepoStmt } from '../index.js';
import { generateJavaSource, validateProgramAgainstConfiguration } from '../index.js';

const meta = (blockId: string) => ({ blockId, blockType: 'test' });
const num = (value: number): NepoExpr => ({ kind: 'NumConst', meta: meta('n'), value });
const ref = (name: string): NepoExpr => ({ kind: 'VarRef', meta: meta(name), name });
const assign = (varName: string, expr: NepoExpr): NepoStmt => ({
  kind: 'AssignStmt',
  meta: meta('set'),
  varName,
  expr,
});

const program = (mainStatements: NepoStmt[], extra: Partial<NepoProgram> = {}): NepoProgram => ({
  robot: 'ev3lejosv1',
  startMeta: meta('start'),
  globalVariables: [],
  methods: [],
  mainStatements,
  ...extra,
});

const motor = (name: string, regulated: boolean) => ({
  id: name,
  name,
  componentType: 'MOTOR',
  isBuiltin: false,
  connections: { PORT: name },
  properties: { MOTOR_REGULATION: regulated ? 'TRUE' : 'FALSE' },
});

const java = (statements: NepoStmt[], extra: Partial<NepoProgram> = {}) =>
  generateJavaSource(
    program(statements, extra),
    {
      robot: 'ev3lejosv1',
      components: { B: motor('B', true), D: motor('D', false) },
    },
    getRequiredPlatformManifest('ev3lejosv1').codegen,
  );

describe('Java generator', () => {
  it('generates every kind of repeat loop', () => {
    const loop = (mode: string, extra: object): NepoStmt =>
      Object.assign(
        { kind: 'RepeatStmt', meta: meta(mode), mode, statements: [] },
        extra,
      ) as NepoStmt;
    const code = java([
      loop('TIMES', { times: num(3) }),
      loop('WHILE', { condition: ref('go') }),
      loop('UNTIL', { condition: ref('done') }),
      loop('FOR', { varName: 'i', from: num(1), to: num(10), step: num(2) }),
      loop('FOR_EACH', { varName: 'x', listExpr: ref('l') }),
      loop('FOREVER', {}),
    ]);
    expect(code).toContain('for ( int k0 = 0; k0 < 3f; k0+=1 ) {');
    expect(code).toContain('while ( ___go ) {');
    expect(code).toContain('while ( !(___done) ) {');
    expect(code).toContain('for ( float ___i = 1f; ___i < 10f; ___i += 2f ) {');
    expect(code).toContain('for ( float ___x : ___l ) {');
    expect(code).toContain('        if ( true ) {\n        while ( true ) {');
  });

  it('generates lists, math, and text', () => {
    const code = java([
      assign('l', {
        kind: 'ListCreateExpr',
        meta: meta('c'),
        itemType: 'NUMBER',
        items: [num(1), num(2)],
      }),
      {
        kind: 'ListSetIndexStmt',
        meta: meta('s'),
        op: 'SET',
        position: 'FROM_END',
        list: ref('l'),
        index: num(0),
        value: num(5),
      },
      {
        kind: 'ListSetIndexStmt',
        meta: meta('i'),
        op: 'INSERT',
        position: 'LAST',
        list: ref('l'),
        value: num(6),
      },
      assign('x', {
        kind: 'ListGetIndexExpr',
        meta: meta('g'),
        op: 'GET_REMOVE',
        position: 'FIRST',
        list: ref('l'),
      }),
      assign('m', { kind: 'MathOnListExpr', meta: meta('m'), op: 'MEDIAN', list: ref('l') }),
      assign('r', { kind: 'MathSingleExpr', meta: meta('r'), func: 'ROOT', arg: num(9) }),
      assign('p', { kind: 'MathPropExpr', meta: meta('p'), prop: 'PRIME', arg1: num(7) }),
      { kind: 'TextAppendStmt', meta: meta('t'), varName: 's', text: num(1) },
    ]);
    expect(code).toContain('___l = new ArrayList<>(Arrays.asList((float) 1f, (float) 2f));');
    expect(code).toContain('___l.set((int) ((___l.size() - 1) - 0f), 5f);');
    expect(code).toContain('___l.add(6f);');
    expect(code).toContain('___x = ___l.remove( (int) (0));');
    expect(code).toContain('___m = _median(___l);');
    expect(code).toContain('___r = (float) Math.sqrt(9f);');
    expect(code).toContain('___p = _isPrime(7f);');
    expect(code).toContain('___s += String.valueOf(1f);');
    // Only the helper methods the program uses
    expect(code).toContain('private float _median(List<Float> list) {');
    expect(code).toContain('private boolean _isPrime(float number) {');
    expect(code).not.toContain('_standardDeviation');
  });

  it('generates EV3 actions for regulated and unregulated motors', () => {
    const code = java([
      {
        kind: 'MotorOnActionStmt',
        meta: meta('on'),
        port: 'B',
        speed: num(30),
        durationMode: 'ROTATIONS',
        durationValue: num(2),
      },
      { kind: 'MotorOnActionStmt', meta: meta('on2'), port: 'D', speed: num(30) },
      { kind: 'MotorStopActionStmt', meta: meta('stop'), port: 'D', mode: 'NONFLOAT' },
      { kind: 'SensorResetStmt', meta: meta('enc'), sensorType: 'ENCODER', port: 'B' },
      { kind: 'SensorResetStmt', meta: meta('gyro'), sensorType: 'GYRO', port: '2' },
      {
        kind: 'StatusLightActionStmt',
        meta: meta('light'),
        port: 'L',
        mode: 'FLASH',
        color: 'RED',
      },
      {
        kind: 'CurveActionStmt',
        meta: meta('curve'),
        direction: 'FOREWARD',
        speedLeft: num(10),
        speedRight: num(20),
      },
    ]);
    expect(code).toContain(
      'hal.rotateRegulatedMotor(ActorPort.B, 30f, MotorMoveMode.ROTATIONS, 2f);',
    );
    expect(code).toContain('hal.turnOnUnregulatedMotor(ActorPort.D, 30f);');
    expect(code).toContain('hal.stopUnregulatedMotor(ActorPort.D, MotorStopMode.NONFLOAT);');
    expect(code).toContain('hal.resetRegulatedMotorTacho(ActorPort.B);');
    expect(code).toContain('hal.resetGyroSensor(SensorPort.S2);');
    expect(code).toContain('hal.ledOn(BrickLedColor.RED, BlinkMode.FLASH);');
    expect(code).toContain('hal.driveInCurve(DriveDirection.FOREWARD, 10f, 20f);');
  });

  it('compares colours with the EV3 colours of the palette', () => {
    const sensor: NepoExpr = {
      kind: 'SensorExpr',
      meta: meta('sensor'),
      sensorType: 'COLOR',
      mode: 'COLOUR',
      port: '3',
    };
    const code = java([
      assign('red', {
        kind: 'BinaryExpr',
        meta: meta('eq'),
        op: 'EQ',
        left: sensor,
        right: { kind: 'ColorConst', meta: meta('c'), hexValue: '#b30006' },
      }),
      assign('none', { kind: 'ColorConst', meta: meta('n'), hexValue: '#585858' }),
    ]);
    expect(code).toContain('___red = (hal.getColorSensorColour(SensorPort.S3) == PickColor.RED);');
    expect(code).toContain('___none = PickColor.NONE;');
  });

  it('generates the neural network with weights, biases, and activation', () => {
    const code = java([{ kind: 'NnStepStmt', meta: meta('step') }], {
      robot: 'xNN',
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
        activationKey: 'tanh',
        numHiddenLayers: 0,
      },
    });
    expect(code).toContain('    private float ____w_i1_o1 = 0.5f;');
    expect(code).toContain('        ____o1 = ____b_o1 + ____i1 * ____w_i1_o1;');
    expect(code).toContain('        ____o1 = (float) Math.tanh(____o1);');
    expect(code).toContain('        ____nnStep();');
  });
});

describe('Java blocks the EV3 does not support', () => {
  it('are reported', () => {
    const manifest = {
      id: 'ev3lejosv1',
      displayName: 'EV3',
      targetLanguage: 'java',
      hasSimulation: false,
      configurationStyle: 'port-blocks',
      codegen: { runtime: 'lejos' },
    } as unknown as RobotPluginManifest;
    const unsupported = (statements: NepoStmt[]) =>
      validateProgramAgainstConfiguration(
        program(statements),
        { robot: 'ev3lejosv1', components: {} },
        manifest,
      )
        .diagnostics.filter((d) => d.code === 'UNSUPPORTED_ON_ROBOT')
        .map((d) => d.blockId);

    expect(
      unsupported([{ kind: 'SensorResetStmt', meta: meta('t'), sensorType: 'TIMER', port: '1' }]),
    ).toEqual([]);
    expect(
      unsupported([
        { kind: 'SensorResetStmt', meta: meta('o'), sensorType: 'ODOMETRY', port: '1' },
      ]),
    ).toEqual(['o']);
    expect(unsupported([{ kind: 'LedOffActionStmt', meta: meta('led'), port: 'R' }])).toEqual([
      'led',
    ]);
    // Colours outside the EV3 palette
    const colour = (hexValue: string): NepoStmt =>
      assign('c', { kind: 'ColorConst', meta: meta(hexValue), hexValue });
    expect(unsupported([colour('#b30006')])).toEqual([]);
    expect(unsupported([colour('#ff00ff')])).toEqual(['#ff00ff']);
    expect(
      unsupported([
        {
          kind: 'MotorOnActionStmt',
          meta: meta('ms'),
          port: 'B',
          speed: num(30),
          durationMode: 'MILLISECONDS',
          durationValue: num(500),
        },
      ]),
    ).toEqual(['ms']);
  });
});
