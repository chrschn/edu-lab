import type { RobotId, RobotPluginManifest } from '@edulab/protocol';
import { getRequiredPlatformManifest } from '@edulab/platforms';
import { describe, expect, it } from 'vitest';
import type { NepoExpr, NepoProgram, NepoStmt } from '../index.js';
import { generateCppSource, validateProgramAgainstConfiguration } from '../index.js';

const meta = (blockId: string) => ({ blockId, blockType: 'test' });
const num = (value: number): NepoExpr => ({ kind: 'NumConst', meta: meta('n'), value });
const ref = (name: string): NepoExpr => ({ kind: 'VarRef', meta: meta(name), name });
const assign = (varName: string, expr: NepoExpr): NepoStmt => ({
  kind: 'AssignStmt',
  meta: meta('set'),
  varName,
  expr,
});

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

const cpp = (robot: RobotId, statements: NepoStmt[], extra: Partial<NepoProgram> = {}) =>
  generateCppSource(
    program(robot, statements, extra),
    { robot, components: {} },
    getRequiredPlatformManifest(robot).codegen,
  );

describe('C++ generator', () => {
  it('generates list operations with the NEPO list helpers', () => {
    const code = cpp('uno', [
      {
        kind: 'ListSetIndexStmt',
        meta: meta('a'),
        op: 'SET',
        position: 'FROM_END',
        list: ref('l'),
        index: num(1),
        value: num(5),
      },
      {
        kind: 'ListSetIndexStmt',
        meta: meta('b'),
        op: 'INSERT',
        position: 'LAST',
        list: ref('l'),
        value: num(6),
      },
      {
        kind: 'ListSetIndexStmt',
        meta: meta('c'),
        op: 'REMOVE',
        position: 'FIRST',
        list: ref('l'),
      },
      assign('x', {
        kind: 'ListGetIndexExpr',
        meta: meta('d'),
        op: 'GET_REMOVE',
        position: 'LAST',
        list: ref('l'),
      }),
      assign('n', { kind: 'ListLengthExpr', meta: meta('e'), list: ref('l') }),
      assign('m', { kind: 'MathOnListExpr', meta: meta('f'), op: 'MEDIAN', list: ref('l') }),
      assign('r', {
        kind: 'ListRepeatExpr',
        meta: meta('g'),
        itemType: 'NUMBER',
        item: num(0),
        count: num(3),
      }),
    ]);
    expect(code).toContain('_setListElementByIndex(___l, ___l.size() - 1 - 1, 5);');
    expect(code).toContain('___l.push_back(6);');
    expect(code).toContain('_removeListElementByIndex(___l, 0);');
    expect(code).toContain('___x = _getAndRemoveListElementByIndex(___l, ___l.size() - 1);');
    expect(code).toContain('___n = ((int) ___l.size());');
    expect(code).toContain('___m = _getListMedian(___l);');
    expect(code).toContain('___r = _createListRepeat(3, (double) 0);');
  });

  it('uses robot-specific functions', () => {
    const random: NepoStmt = assign('x', {
      kind: 'MathRandomIntExpr',
      meta: meta('r'),
      from: num(1),
      to: num(6),
    });
    expect(cpp('calliope2017', [random])).toContain('(_uBit.random((6) - (1) + 1) + (1))');
    expect(cpp('bob3', [random])).toContain('randomNumber(1, 6)');
    expect(cpp('uno', [random])).toContain('_randomIntegerInRange(1, 6)');

    const append: NepoStmt = {
      kind: 'TextAppendStmt',
      meta: meta('t'),
      varName: 's',
      text: num(1),
    };
    expect(cpp('calliope2017', [append])).toContain('___s = ___s + ManagedString(1);');
    expect(cpp('uno', [append])).toContain('___s += String(1);');
  });

  it('calls the math functions, with those for decimals on the Calliope', () => {
    const call = (
      robot: RobotId,
      func: Extract<NepoExpr, { kind: 'MathSingleExpr' }>['func'],
    ): string =>
      cpp(robot, [assign('x', { kind: 'MathSingleExpr', meta: meta('m'), func, arg: ref('y') })]);
    expect(call('calliope2017', 'ABS')).toContain('___x = fabs(___y);');
    expect(call('uno', 'ABS')).toContain('___x = abs(___y);');
    expect(call('uno', 'LN')).toContain('___x = log(___y);');
    expect(call('calliope2017', 'POW10')).toContain('___x = pow(10.0, ___y);');
    expect(call('calliope2017', 'ASIN')).toContain('___x = (180.0 / M_PI * asin(___y));');
    const constrain = assign('x', {
      kind: 'MathConstrainExpr',
      meta: meta('c'),
      value: ref('y'),
      low: num(1),
      high: num(2),
    });
    expect(cpp('calliope2017', [constrain])).toContain('___x = fmin(fmax(___y, 1), 2);');
    const divide = assign('x', {
      kind: 'BinaryExpr',
      meta: meta('d'),
      op: 'DIVIDE',
      left: num(1),
      right: num(2),
    });
    expect(cpp('calliope2017', [divide])).toContain('___x = (1 / ((double) 2));');
    expect(cpp('uno', [divide])).toContain('___x = (1 / 2);');
  });

  it('uses the types and texts of the Calliope runtime', () => {
    const colour: NepoExpr = { kind: 'ColorConst', meta: meta('c'), hexValue: '#ff0000' };
    const globalVariables: NepoProgram['globalVariables'] = [
      { meta: meta('s'), name: 's', varType: 'STRING' },
      { meta: meta('c'), name: 'c', varType: 'COLOUR' },
      { meta: meta('l'), name: 'l', varType: 'ARRAY_STRING' },
    ];
    const statements: NepoStmt[] = [
      { kind: 'SerialWriteActionStmt', meta: meta('a'), value: colour },
      { kind: 'SerialWriteActionStmt', meta: meta('b'), value: ref('c') },
      { kind: 'DisplayTextActionStmt', meta: meta('d'), mode: 'TEXT', text: num(1) },
    ];
    const code = cpp('calliope2017', statements, { globalVariables });
    expect(code).toContain(
      'ManagedString ___s;\nMicroBitColor ___c;\nstd::list<ManagedString> ___l;',
    );
    expect(code).toContain(
      [
        '    _serialWrite(_castColorToString(MicroBitColor(255, 0, 0, 255)));',
        '    _serialWrite(_castColorToString(___c));',
        '    _uBit.display.scroll(ManagedString(1));',
      ].join('\n'),
    );
    expect(cpp('uno', [], { globalVariables })).toContain('String ___s;\nuint32_t ___c;');
  });

  it('passes lists that are no variables to the list helpers of the Calliope', () => {
    const list: NepoExpr = {
      kind: 'ListCreateExpr',
      meta: meta('l'),
      itemType: 'NUMBER',
      items: [num(1), num(2)],
    };
    const sum = assign('x', { kind: 'MathOnListExpr', meta: meta('s'), op: 'SUM', list });
    expect(cpp('calliope2017', [sum])).toContain(
      '___x = _getListSum(_lvalue(std::list<double>{1, 2}));',
    );
  });

  it('lets the functions of the Calliope change the lists they get', () => {
    const methods: NepoProgram['methods'] = [
      {
        meta: meta('m'),
        name: 'f',
        parameters: [
          { name: 'l', paramType: 'ARRAY_NUMBER' },
          { name: 'n', paramType: 'NUMBER' },
        ],
        returnType: 'VOID',
        statements: [],
      },
    ];
    expect(cpp('calliope2017', [], { methods })).toContain(
      'void ____f(std::list<double> &___l, double ___n) {',
    );
  });

  it('reads the timers and starts the accelerometer of the Calliope', () => {
    const sensor = (sensorType: string, port: string): NepoStmt =>
      assign('x', { kind: 'SensorExpr', meta: meta('s'), sensorType, mode: 'VALUE', port });
    const code = cpp('calliope2017', [
      sensor('TIMER', '1'),
      { kind: 'SensorResetStmt', meta: meta('r'), sensorType: 'TIMER', port: '2' },
    ]);
    expect(code).toContain('int _initTime = 0;\nint _initTime2 = 0;');
    expect(code).toContain('___x = (_uBit.systemTime() - _initTime);');
    expect(code).toContain('_initTime2 = _uBit.systemTime();');
    expect(code).not.toContain('updateSample');
    expect(cpp('calliope2017', [sensor('GESTURE', 'NO_PORT')])).toContain(
      '    _uBit.init();\n    _uBit.accelerometer.updateSample();',
    );
  });

  it('declares the helpers and timer variables a program uses', () => {
    const code = cpp('uno', [
      assign('p', { kind: 'MathPropExpr', meta: meta('p'), prop: 'PRIME', arg1: num(7) }),
      { kind: 'SensorResetStmt', meta: meta('reset'), sensorType: 'TIMER', port: '1' },
    ]);
    expect(code).toContain('inline bool _isPrime(double d) {');
    expect(code).toContain('unsigned long __time_1 = millis();');
    expect(code).toContain('    __time_1 = millis();');
    expect(code.indexOf('inline bool _isPrime')).toBeLessThan(code.indexOf('void setup()'));
  });

  it('generates waits and drive actions', () => {
    const wait: NepoStmt = {
      kind: 'WaitStmt',
      meta: meta('w'),
      branches: [{ condition: ref('done'), statements: [] }],
    };
    expect(cpp('uno', [wait])).toContain(
      '    while (true) {\n        if ( ___done ) {\n            break;\n        }\n        delay(1);\n    }',
    );

    const drive: NepoStmt = {
      kind: 'DriveActionStmt',
      meta: meta('d'),
      direction: 'BACKWARD',
      speed: num(50),
      distance: num(20),
    };
    expect(cpp('mbot', [drive])).toContain('_meDrive.drive(50, 0, 20);');
    expect(cpp('botnroll', [drive])).toContain('bnr.moveTime(-50, -50, 20);');
  });

  it('generates the neural network with weights, biases, and activation', () => {
    const code = cpp('uno', [{ kind: 'NnStepStmt', meta: meta('step') }], {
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
        activationKey: 'sigmoid',
        numHiddenLayers: 0,
      },
    });
    expect(code).toContain('double ____w_i1_o1 = 0.5;');
    expect(code).toContain('    ____o1 = ____b_o1 + ____i1 * ____w_i1_o1;');
    expect(code).toContain('    ____o1 = 1 / (1 + exp(-____o1));');
    expect(code).toContain('    ____nnStep();');
  });
});

describe('C++ blocks only some robots support', () => {
  const unsupported = (robot: RobotId, statements: NepoStmt[]) => {
    const manifest = {
      id: robot,
      displayName: robot,
      targetLanguage: 'cpp',
      codegen: getRequiredPlatformManifest(robot).codegen,
      hasSimulation: false,
      configurationStyle: 'new-visual',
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
    const stop: NepoStmt = { kind: 'StopDriveStmt', meta: meta('stop') };
    expect(unsupported('mbot', [stop])).toEqual([]);
    expect(unsupported('uno', [stop])).toEqual(['stop']);
    expect(
      unsupported('uno', [
        { kind: 'SensorResetStmt', meta: meta('t'), sensorType: 'TIMER', port: '1' },
      ]),
    ).toEqual([]);
    expect(
      unsupported('uno', [
        { kind: 'SensorResetStmt', meta: meta('g'), sensorType: 'GYRO', port: '1' },
      ]),
    ).toEqual(['g']);
    expect(
      unsupported('calliope2017', [{ kind: 'PlayFileActionStmt', meta: meta('f'), fileName: '1' }]),
    ).toEqual(['f']);
    // Buttons: read by the Calliope's code, but not by an Uno's.
    const button = (robot: RobotId) =>
      unsupported(robot, [
        assign('b', {
          kind: 'SensorExpr',
          meta: meta('k'),
          sensorType: 'KEYS',
          mode: 'PRESSED',
          port: 'A',
        }),
      ]);
    expect(button('calliope2017')).toEqual([]);
    expect(button('uno')).toEqual(['k']);
  });
});
