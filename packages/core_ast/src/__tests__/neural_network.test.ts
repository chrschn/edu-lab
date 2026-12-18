import { getRequiredPlatformManifest } from '@edulab/platforms';
import type { NeuralNetwork, RobotId } from '@edulab/protocol';
import { describe, expect, it } from 'vitest';
import type { BlocklyBlockState, BlocklyWorkspaceState } from '../index.js';
import {
  canRenameNeuron,
  defaultNeuralNetwork,
  forward,
  invalidNeuronNames,
  migrateLegacyXml,
  neuronBias,
  neuronWeight,
  nnCsv,
  nnLoss,
  parseBlocklyWorkspaceToAst,
  parseNnCsv,
  parseNnNumber,
  steppedNnText,
  trainedNetwork,
  validateProgramAgainstConfiguration,
  withHiddenLayerAdded,
  withHiddenLayerRemoved,
  withLayerSize,
  withNeuronBias,
  withNeuronRenamed,
  withNeuronWeight,
  withRandomValues,
  withRoundedValues,
} from '../index.js';

/** Inputs a, b; hidden h1–h3; outputs o1, o2. */
const NET: NeuralNetwork = {
  inputs: ['a', 'b'],
  hiddenNeurons: [['h1', 'h2', 'h3']],
  outputs: ['o1', 'o2'],
  weights: [
    [
      [0.5, -1, 0],
      [1, 0.5, 2],
    ],
    [
      [1, 0],
      [-2, 1],
      [0.5, 0],
    ],
  ],
  biases: [
    [0, 1, -1],
    [0.5, 0],
  ],
  activation: 'linear',
  learningRate: 0.03,
};

const INPUTS = new Map([
  ['a', 1],
  ['b', 2],
]);

describe('neural network forward pass', () => {
  it('computes every layer', () => {
    const values = forward(NET, INPUTS);
    expect(Object.fromEntries(values)).toEqual({
      a: 1,
      b: 2,
      h1: 2.5,
      h2: 1,
      h3: 3,
      o1: 2.5,
      o2: 1,
    });
  });

  it('applies the activation to hidden and output neurons', () => {
    const values = forward({ ...NET, activation: 'tanh' }, INPUTS);
    const [h1, h2, h3] = [Math.tanh(2.5), Math.tanh(1), Math.tanh(3)];
    expect(values.get('o1')).toBeCloseTo(Math.tanh(0.5 + h1 - 2 * h2 + 0.5 * h3));
    expect(values.get('o2')).toBeCloseTo(Math.tanh(h2));
  });

  it('steps up to a layer', () => {
    expect([...forward(NET, INPUTS, 1).keys()]).toEqual(['a', 'b', 'h1', 'h2', 'h3']);
  });

  it('reads 0 for missing inputs', () => {
    expect(forward(NET, new Map()).get('h2')).toBe(1);
  });

  it('clips bool to 0 or 1', () => {
    const values = forward({ ...NET, activation: 'bool' }, INPUTS);
    expect([values.get('h1'), values.get('o2')]).toEqual([1, 1]);
  });
});

describe('neural network lookups', () => {
  it('finds weights only between adjacent layers', () => {
    expect(neuronWeight(NET, 'b', 'h3')).toBe(2);
    expect(neuronWeight(NET, 'h2', 'o1')).toBe(-2);
    expect(neuronWeight(NET, 'a', 'o1')).toBeUndefined();
    expect(neuronWeight(NET, 'h1', 'a')).toBeUndefined();
  });

  it('finds biases of hidden and output neurons only', () => {
    expect(neuronBias(NET, 'h3')).toBe(-1);
    expect(neuronBias(NET, 'o1')).toBe(0.5);
    expect(neuronBias(NET, 'a')).toBeUndefined();
  });

  it('sets weights and biases by name', () => {
    const nn = withNeuronBias(withNeuronWeight(NET, 'h3', 'o2', 4), 'o2', -1);
    expect(neuronWeight(nn, 'h3', 'o2')).toBe(4);
    expect(neuronBias(nn, 'o2')).toBe(-1);
    expect(withNeuronWeight(NET, 'a', 'o1', 4)).toBe(NET);
  });
});

describe('neural network editing', () => {
  it('keeps weights with their neurons when a layer shrinks and grows', () => {
    const nn = withLayerSize(withLayerSize(NET, 1, 2), 1, 3);
    expect(nn.hiddenNeurons).toEqual([['h1', 'h2', 'h1n1']]);
    expect(neuronWeight(nn, 'b', 'h2')).toBe(0.5);
    expect(neuronWeight(nn, 'b', 'h1n1')).toBe(0);
    expect(neuronWeight(nn, 'h2', 'o1')).toBe(-2);
  });

  it('names new inputs and outputs', () => {
    const nn = withLayerSize(withLayerSize(defaultNeuralNetwork(), 0, 2), 1, 3);
    expect(nn.inputs).toEqual(['i1', 'i2']);
    expect(nn.outputs).toEqual(['o1', 'o2', 'o3']);
    expect(neuronWeight(nn, 'i1', 'o1')).toBe(1);
  });

  it('clamps layer sizes', () => {
    expect(withLayerSize(NET, 0, 0).inputs).toEqual(['a']);
    expect(withLayerSize(NET, 2, 20).outputs).toHaveLength(9);
  });

  it('adds and removes hidden layers before the outputs', () => {
    const added = withHiddenLayerAdded(NET);
    expect(added.hiddenNeurons).toEqual([
      ['h1', 'h2', 'h3'],
      ['h2n1', 'h2n2'],
    ]);
    expect(added.weights.map((w) => [w.length, w[0]?.length])).toEqual([
      [2, 3],
      [3, 2],
      [2, 2],
    ]);
    expect(neuronWeight(added, 'a', 'h1')).toBe(0.5);
    // The removed layer's links are gone, so the old hidden layer reconnects at 0.
    const removed = withHiddenLayerRemoved(added);
    expect(removed.hiddenNeurons).toEqual(NET.hiddenNeurons);
    expect(neuronWeight(removed, 'h1', 'o1')).toBe(0);
    expect(neuronBias(removed, 'o1')).toBe(0.5);
    expect(withHiddenLayerRemoved(withHiddenLayerRemoved(added)).hiddenNeurons).toEqual([]);
  });

  it('renames a neuron with its weights', () => {
    const nn = withNeuronRenamed(NET, 'h2', 'speed');
    expect(neuronWeight(nn, 'speed', 'o1')).toBe(-2);
    expect(neuronBias(nn, 'speed')).toBe(1);
  });

  it('draws random values in range', () => {
    const nn = withRandomValues(NET, -1, 1, () => 0.75);
    expect(nn.weights.flat(2).every((w) => w === 0.5)).toBe(true);
    expect(nn.biases.flat().every((b) => b === 0.5)).toBe(true);
  });
});

describe('neuron names', () => {
  it('must be identifiers and unique', () => {
    expect(canRenameNeuron(NET, 'h1', 'left_speed')).toBe(true);
    expect(canRenameNeuron(NET, 'h1', 'h1')).toBe(true);
    expect(canRenameNeuron(NET, 'h1', 'h2')).toBe(false);
    expect(canRenameNeuron(NET, 'h1', '1h')).toBe(false);
    expect(canRenameNeuron(NET, 'h1', 'a b')).toBe(false);
  });

  it('reports malformed and duplicate names', () => {
    expect(invalidNeuronNames({ ...NET, inputs: ['a', 'x-y'], outputs: ['a', 'o2'] })).toEqual([
      'x-y',
      'a',
    ]);
  });
});

describe('weights as the user types them', () => {
  it.each([
    ['1.5', 1.5],
    ['-1,0', -1],
    ['1,000.5', 1000.5],
    ['*2', 2],
    ['/4', 0.25],
    [':2', 0.5],
    ['-1/15', -1 / 15],
    ['', 0],
    [' 3 ', 3],
  ])('parses %j', (text, value) => {
    expect(parseNnNumber(text)).toBeCloseTo(value);
  });

  it.each(['abc', '0x10', '/0', '1/0', '1/2/3', '/1/2'])('rejects %j', (text) => {
    expect(parseNnNumber(text)).toBeUndefined();
  });
});

describe('steppedNnText', () => {
  const format = (value: number) => String(Math.round(value * 1e10) / 1e10);

  it.each([
    ['0.5', 1, '1.5'],
    ['1,5', -1, '0.5'],
    ['', 1, '1'],
    ['0.1', 0.2, '0.3'],
    ['/2', 1, '/3'],
    [':4', -1, ':3'],
    ['*2', 1, '*3'],
    ['1/3', 1, '4/3'],
    ['-1/15', 1, '14/15'],
    ['/1', -1, '0'],
  ])('steps %j by %d to %j', (text, step, stepped) => {
    expect(steppedNnText(text, step, format)).toBe(stepped);
  });

  it('leaves text that is no number', () => {
    expect(steppedNnText('abc', 1, format)).toBeUndefined();
  });
});

describe('legacy neural networks', () => {
  const xml = (data: string) =>
    `<export xmlns="http://de.fhg.iais.roberta.blockly"><program><block_set robottype="ev3" xmlversion="3.1">
<instance x="0" y="0"><block type="robControls_start" id="s"><mutation declare="false"/>
<field name="DEBUG">FALSE</field><data>${data}</data></block></instance>
</block_set></program><config><block_set robottype="ev3"/></config></export>`;

  it('converts weights as typed and drops the padding layers', () => {
    const data = JSON.stringify({
      activationKey: 'relu',
      learningRate: 0.03,
      numHiddenLayers: 1,
      networkShape: [2],
      inputs: ['i1'],
      outputs: ['o1'],
      hiddenNeurons: [['left', 'right']],
      weights: [[['/2', '-1,5']], [['1'], ['-1/4']], [[]]],
      biases: [['0'], ['1', '0'], ['2']],
      precision: '2',
    });
    const nn = migrateLegacyXml(xml(data), 'ev3dev').neuralNetwork;
    expect(nn).toEqual({
      inputs: ['i1'],
      hiddenNeurons: [['left', 'right']],
      outputs: ['o1'],
      weights: [[[0.5, -1.5]], [[1], [-0.25]]],
      biases: [[1, 0], [2]],
      activation: 'relu',
      learningRate: 0.03,
      precision: 2,
    });
  });

  const LEGACY_DEFAULT = JSON.stringify({
    learningRate: 0.03,
    activationKey: 'linear',
    networkShape: [],
    weights: [[['1']], [[]]],
    biases: [['0'], ['0']],
    inputs: ['n1'],
    outputs: ['n2'],
    hiddenNeurons: [],
  });

  it('moves the network out of the start block', () => {
    const migrated = migrateLegacyXml(xml(LEGACY_DEFAULT), 'ev3dev');
    expect(migrated.neuralNetwork?.inputs).toEqual(['n1']);
    expect(migrated.programWorkspace.blocks?.blocks[0]?.data).toBeUndefined();
  });

  it('needs the extension for a network other than the server default', () => {
    expect(migrateLegacyXml(xml(LEGACY_DEFAULT), 'ev3dev').usesNeuralNetwork).toBe(false);
    const changed = LEGACY_DEFAULT.replace('[[["1"]],[[]]]', '[[["2"]],[[]]]');
    expect(migrateLegacyXml(xml(changed), 'ev3dev').usesNeuralNetwork).toBe(true);
  });

  it('needs the extension for neural network blocks', () => {
    const withStep = xml(LEGACY_DEFAULT).replace(
      '<data>',
      '<statement name="ST"><block type="robActions_NNstep" id="n"/></statement><data>',
    );
    expect(migrateLegacyXml(withStep, 'ev3dev').usesNeuralNetwork).toBe(true);
  });

  it('names the hidden neurons of old networks', () => {
    const data = JSON.stringify({
      networkShape: [2],
      inputs: ['n1'],
      outputs: ['n2'],
      weights: [[['1', '1']], [['1'], ['1']], [[]]],
      biases: [['0'], ['0', '0'], ['0']],
    });
    const nn = migrateLegacyXml(xml(data), 'ev3dev').neuralNetwork;
    expect(nn?.hiddenNeurons).toEqual([['h1n1', 'h1n2']]);
    expect(nn?.activation).toBe('linear');
  });
});

describe('neural network validation', () => {
  /** Diagnostics of the NN blocks `blocks` chained under the start block, with network `nn`. */
  function diagnostics(
    blocks: BlocklyBlockState[],
    nn: NeuralNetwork = NET,
    robot: RobotId = 'xNN',
  ) {
    const manifest = getRequiredPlatformManifest(robot);
    const configuration = manifest.presetConfigurations[0].configuration;
    const chain = blocks.reduceRight<BlocklyBlockState | undefined>(
      (next, block) => ({ ...block, ...(next ? { next: { block: next } } : {}) }),
      undefined,
    );
    const workspace: BlocklyWorkspaceState = {
      blocks: {
        languageVersion: 0,
        blocks: [
          { type: 'robControls_start', id: 'start', ...(chain ? { next: { block: chain } } : {}) },
        ],
      },
    };
    const ast = parseBlocklyWorkspaceToAst(workspace, robot, nn);
    return validateProgramAgainstConfiguration(ast, configuration, manifest)
      .diagnostics.filter((d) => d.code.startsWith('NN_'))
      .map((d) => [d.blockId, d.messageI18nKey, d.messageParams]);
  }
  const num = { shadow: { type: 'math_number', id: 'n', fields: { NUM: 1 } } };

  it('accepts neurons in their roles', () => {
    expect(
      diagnostics([
        {
          type: 'robActions_set_inputneuron_val',
          id: 'a',
          fields: { NAME: 'a' },
          inputs: { VALUE: num },
        },
        {
          type: 'robActions_set_weight',
          id: 'b',
          fields: { FROM: 'h1', TO: 'o2' },
          inputs: { VALUE: num },
        },
        { type: 'robActions_set_bias', id: 'c', fields: { NAME: 'h3' }, inputs: { VALUE: num } },
        { type: 'robActions_nnstep', id: 'd' },
      ]),
    ).toEqual([]);
  });

  it('reports each block naming a neuron the network lacks there', () => {
    expect(
      diagnostics([
        {
          type: 'robActions_set_inputneuron_val',
          id: 'a',
          fields: { NAME: 'o1' },
          inputs: { VALUE: num },
        },
        {
          type: 'robActions_set_weight',
          id: 'b',
          fields: { FROM: 'a', TO: 'o1' },
          inputs: { VALUE: num },
        },
        { type: 'robActions_set_bias', id: 'c', fields: { NAME: 'b' }, inputs: { VALUE: num } },
      ]),
    ).toEqual([
      ['a', 'VALIDATION_NN_UNKNOWN_INPUT', { name: 'o1' }],
      ['b', 'VALIDATION_NN_NOT_CONNECTED', { from: 'a', to: 'o1' }],
      ['c', 'VALIDATION_NN_NO_BIAS', { name: 'b' }],
    ]);
  });

  it('reports invalid neuron names only if the program uses the network', () => {
    const nn = { ...NET, hiddenNeurons: [['h1', 'h-2', 'a']] };
    expect(diagnostics([{ type: 'robActions_nnstep', id: 'd' }], nn)).toEqual([
      [undefined, 'VALIDATION_NN_INVALID_NAMES', { names: 'h-2, a' }],
    ]);
    expect(diagnostics([], nn)).toEqual([]);
  });

  it('reports an activation or decimals the robot cannot compute', () => {
    const step = [{ type: 'robActions_nnstep', id: 'd' }];
    const nn: NeuralNetwork = { ...NET, activation: 'relu' };
    expect(diagnostics(step, nn, 'edisonv2')).toEqual([
      [
        undefined,
        'VALIDATION_NN_UNSUPPORTED_ACTIVATION',
        { activation: 'relu', activations: 'linear' },
      ],
      [undefined, 'VALIDATION_NN_NOT_INTEGER', {}],
    ]);
    const whole = withRoundedValues({ ...NET, activation: 'linear' });
    expect(diagnostics(step, whole, 'edisonv2')).toEqual([]);
    expect(diagnostics([], nn, 'edisonv2')).toEqual([]);
    expect(diagnostics(step, nn)).toEqual([]);
  });
});

describe('test data as CSV', () => {
  it('reads rows of numbers, with or without a header', () => {
    expect(parseNnCsv('1;2\r\n-0,5;1/2\n\n', 2)).toEqual([
      ['1', '2'],
      ['-0,5', '1/2'],
    ]);
    expect(parseNnCsv('a;b\n1;2\n', 2)).toEqual([['1', '2']]);
    expect(parseNnCsv('1\t2', 2)).toEqual([['1', '2']]);
  });

  it('refuses rows with the wrong number of columns or other text', () => {
    expect(parseNnCsv('1;2\n3', 2)).toBeUndefined();
    expect(parseNnCsv('1;x', 2)).toBeUndefined();
    expect(parseNnCsv('a;b\n', 2)).toBeUndefined();
    expect(parseNnCsv('', 1)).toBeUndefined();
  });

  it('writes a header and the rows, empty cells as 0', () => {
    const csv = nnCsv(['a', 'b'], [['1', ''], ['-1,5']]);
    expect(csv).toBe('a;b\n1;0\n-1,5;0\n');
    expect(parseNnCsv(csv, 2)).toEqual([
      ['1', '0'],
      ['-1,5', '0'],
    ]);
  });

  it('quotes non-numeric commas and formula prefixes and rejects oversized CSV imports', () => {
    const csv = nnCsv(['a,=cmd|x', '=SUM(1,2)'], [['1', '2']]);
    expect(csv).toBe('"a,=cmd|x";"\'=SUM(1,2)"\n1;2\n');
    const tooManyRows = `${'1;2\n'.repeat(10_001)}`;
    expect(parseNnCsv(tooManyRows, 2)).toBeUndefined();
  });
});

describe('training', () => {
  /** One input, one output: o = w × i + b. */
  const line: NeuralNetwork = {
    inputs: ['i'],
    hiddenNeurons: [],
    outputs: ['o'],
    weights: [[[0.5]]],
    biases: [[0]],
    activation: 'linear',
    learningRate: 0.1,
  };

  it('computes the loss as half the squared error', () => {
    expect(nnLoss(line, [[2, 3]])).toBeCloseTo(0.5 * (1 - 3) ** 2);
  });

  it('moves weights and biases against the averaged gradient', () => {
    // Output 1, error −2: the weight's gradient is −2 × 2, the bias's −2.
    const trained = trainedNetwork(line, [[2, 3]]);
    expect(trained.weights[0]?.[0]?.[0]).toBeCloseTo(0.5 + 0.1 * 4);
    expect(trained.biases[0]?.[0]).toBeCloseTo(0.2);
    // Two examples with opposite errors cancel out.
    const even = trainedNetwork({ ...line, weights: [[[1]]] }, [
      [1, 2],
      [-1, -2],
    ]);
    expect(even.weights[0]?.[0]?.[0]).toBeCloseTo(1 + 0.1 * 1);
    expect(even.biases[0]?.[0]).toBeCloseTo(0);
  });

  it('learns a straight line', () => {
    const examples = [-2, -1, 0, 1, 2].map((x) => [x, 3 * x - 1]);
    let nn = line;
    for (let epoch = 0; epoch < 500; epoch++) nn = trainedNetwork(nn, examples);
    expect(nn.weights[0]?.[0]?.[0]).toBeCloseTo(3, 3);
    expect(nn.biases[0]?.[0]).toBeCloseTo(-1, 3);
  });

  it('lowers the loss of XOR with a hidden layer', () => {
    const xor = [
      [0, 0, 0],
      [0, 1, 1],
      [1, 0, 1],
      [1, 1, 0],
    ];
    let nn: NeuralNetwork = {
      inputs: ['a', 'b'],
      hiddenNeurons: [['h1', 'h2', 'h3']],
      outputs: ['o'],
      weights: [
        [
          [0.5, -0.4, 0.3],
          [-0.6, 0.7, 0.2],
        ],
        [[0.4], [-0.5], [0.6]],
      ],
      biases: [[0.1, -0.1, 0.05], [0]],
      activation: 'tanh',
      learningRate: 0.3,
    };
    const before = nnLoss(nn, xor);
    for (let epoch = 0; epoch < 2000; epoch++) nn = trainedNetwork(nn, xor);
    expect(nnLoss(nn, xor)).toBeLessThan(before / 10);
    expect(nnLoss(nn, xor)).toBeLessThan(0.05);
  });

  it('agrees with a numeric gradient through a hidden layer', () => {
    const nn: NeuralNetwork = { ...NET, activation: 'sigmoid', learningRate: 1 };
    const example = [0.3, -0.8, 0.2, 0.9];
    const trained = trainedNetwork(nn, [example]);
    const h = 1e-6;
    const w = nn.weights[0]?.[1]?.[2] ?? 0;
    const nudged = (d: number) => nnLoss(withNeuronWeight(nn, 'b', 'h3', w + d), [example]);
    const numeric = (nudged(h) - nudged(-h)) / (2 * h);
    expect(trained.weights[0]?.[1]?.[2]).toBeCloseTo(w - numeric, 5);
  });
});
