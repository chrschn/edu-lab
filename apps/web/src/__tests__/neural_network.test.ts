import type { BlocklyWorkspaceState } from '@edulab/core-ast';
import { defaultNeuralNetwork, withHiddenLayerAdded, withLayerSize } from '@edulab/core-ast';
import type { NeuralNetwork } from '@edulab/protocol';
import * as Blockly from 'blockly';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { loadWorkspaceState } from '../blockly/blockly_typing.js';
import { registerNepoBlocks } from '../blockly/nepo_blocks.js';
import { setBlocklyNeuralNetworkSource } from '../blockly/neuron_fields.js';
import { readBlockSourcesFromLab } from '../blockly/program_preview.js';
import {
  exploreView,
  NN_EXPLORE_START,
  nextExploreStep,
  neuronFormula,
} from '../extensions/neural_network/nn_explore.js';
import { formatNnValue, nnLayout } from '../extensions/neural_network/nn_layout.js';
import { NN_MAX_SNAPSHOTS, withSnapshot } from '../extensions/neural_network/nn_learn.js';
import type { NnSnapshot } from '../extensions/neural_network/nn_learn.js';
import { useLabStore } from '../store/use_lab_store.js';

/** Inputs i1, i2; hidden h1n1, h1n2; output o1. */
const NET: NeuralNetwork = withHiddenLayerAdded(withLayerSize(defaultNeuralNetwork(), 0, 2));

/** The start block followed by `next`. */
function program(next: BlocklyWorkspaceState['blocks']['blocks'][number]): BlocklyWorkspaceState {
  return {
    blocks: {
      languageVersion: 0,
      blocks: [{ type: 'robControls_start', id: 'start', next: { block: next } }],
    },
  };
}

describe('neuron dropdowns', () => {
  let ws: Blockly.Workspace | undefined;
  beforeAll(() => registerNepoBlocks());
  afterEach(() => {
    ws?.dispose();
    readBlockSourcesFromLab();
  });

  /** The options of field `name` of a new block of `type`. */
  function options(type: string, name: string): string[] {
    ws = new Blockly.Workspace();
    const field = ws.newBlock(type).getField(name);
    return field instanceof Blockly.FieldDropdown
      ? field.getOptions().map(([, v]) => String(v))
      : [];
  }

  it('offer the neurons of their role', () => {
    setBlocklyNeuralNetworkSource(() => NET);
    expect(options('robActions_set_inputneuron_val', 'NAME')).toEqual(['i1', 'i2']);
    expect(options('robSensors_get_outputneuron_val', 'NAME')).toEqual(['o1']);
    expect(options('robActions_set_bias', 'NAME')).toEqual(['h1n1', 'h1n2', 'o1']);
    expect(options('robSensors_get_weight', 'TO')).toEqual(['i1', 'i2', 'h1n1', 'h1n2', 'o1']);
  });

  it('keep a neuron the network no longer has', () => {
    setBlocklyNeuralNetworkSource(() => NET);
    ws = new Blockly.Workspace();
    loadWorkspaceState(
      {
        blocks: {
          languageVersion: 0,
          blocks: [
            { type: 'robSensors_get_outputneuron_val', id: 'get', fields: { NAME: 'gone' } },
          ],
        },
      },
      ws,
    );
    const field = ws.getBlockById('get')?.getField('NAME');
    expect(field?.getValue()).toBe('gone');
    expect(field instanceof Blockly.FieldDropdown && field.getOptions().map(([, v]) => v)).toEqual([
      'o1',
      'gone',
    ]);
    expect(NET.outputs).toEqual(['o1']);
  });
});

describe('the neural network of the program', () => {
  it('renames a neuron in the blocks that name it', () => {
    const store = useLabStore.getState();
    store.setRobotPlatform('xNN');
    store.setNeuralNetwork(NET);
    store.updateWorkspaceState(
      program({
        type: 'robActions_set_weight',
        id: 'w',
        fields: { FROM: 'h1n2', TO: 'o1' },
        inputs: {
          VALUE: {
            block: { type: 'robSensors_get_bias', id: 'b', fields: { NAME: 'h1n2' } },
          },
        },
      }),
    );
    useLabStore.getState().renameNeuron('h1n2', 'speed');
    const { neuralNetwork, workspaceState, generatedSourceCode } = useLabStore.getState();
    expect(neuralNetwork.hiddenNeurons).toEqual([['h1n1', 'speed']]);
    const weight = workspaceState.blocks.blocks[0]?.next?.block;
    expect(weight?.fields).toEqual({ FROM: 'speed', TO: 'o1' });
    expect(weight?.inputs?.VALUE?.block?.fields).toEqual({ NAME: 'speed' });
    expect(generatedSourceCode).toContain('____w_speed_o1 = ____b_speed');
  });

  it('refuses names that are taken or malformed', () => {
    useLabStore.getState().setNeuralNetwork(NET);
    useLabStore.getState().renameNeuron('h1n1', 'o1');
    useLabStore.getState().renameNeuron('h1n1', '1x');
    expect(useLabStore.getState().neuralNetwork).toEqual(NET);
  });

  it('names network errors when it refuses to run, as no block shows them', () => {
    const store = useLabStore.getState();
    store.setRobotPlatform('xNN');
    store.updateWorkspaceState(program({ type: 'robActions_nnstep', id: 'step' }));
    useLabStore.getState().setNeuralNetwork({ ...defaultNeuralNetwork(), outputs: ['1o'] });
    useLabStore.getState().setSimRunning(true);
    expect(useLabStore.getState().simRunning).toBe(false);
    expect(useLabStore.getState().statusToast?.message).toContain('Rename: 1o.');
  });
});

describe('network view layout', () => {
  const nn: NeuralNetwork = {
    ...defaultNeuralNetwork(),
    inputs: ['i1', 'i2'],
    hiddenNeurons: [['h1n1', 'h1n2']],
    outputs: ['o1'],
    weights: [
      [
        [0.5, -2],
        [0, 1],
      ],
      [[3], [-1]],
    ],
    biases: [[0.25, 0], [-0.5]],
  };

  it('places each layer in a column, centred on the tallest one', () => {
    const layout = nnLayout(nn);
    expect(layout.layerX).toHaveLength(3);
    const byName = new Map(layout.nodes.map((n) => [n.name, n]));
    const [i1, i2, o1] = ['i1', 'i2', 'o1'].map((name) => byName.get(name));
    expect(i1?.x).toBe(layout.layerX[0]);
    expect(o1?.x).toBe(layout.layerX[2]);
    expect(o1?.y).toBeCloseTo(((i1?.y ?? 0) + (i2?.y ?? 0)) / 2);
    expect(layout.nodes.every((n) => n.y > layout.headerY && n.y < layout.height)).toBe(true);
  });

  it('links every neuron to each of the next layer, with its weight and bias', () => {
    const layout = nnLayout(nn);
    const weights = layout.links.map((l) => `${l.from.name}>${l.to.name}=${l.weight}`);
    expect(weights).toEqual([
      'i1>h1n1=0.5',
      'i2>h1n1=0',
      'i1>h1n2=-2',
      'i2>h1n2=1',
      'h1n1>o1=3',
      'h1n2>o1=-1',
    ]);
    expect(layout.maxWeight).toBe(3);
    expect(layout.nodes.map((n) => n.bias)).toEqual([undefined, undefined, 0.25, 0, -0.5]);
  });

  it('formats values with the locale and at most the chosen decimals', () => {
    expect(formatNnValue(-1.256, 2, 'de')).toBe('-1,26');
    expect(formatNnValue(0.5, 0, 'en')).toBe('1');
    expect(formatNnValue(1234.5, 1, 'de')).toBe('1234,5');
  });
});

describe('exploring the network with test data', () => {
  /** Layers of 2, 2 and 1 neurons. */
  const SIZES = [2, 2, 1];

  it('steps by neuron, by layer or through the whole network, then on to the next row', () => {
    const neuron = nextExploreStep(NN_EXPLORE_START, 'neuron', SIZES, 3);
    expect(neuron).toEqual({ row: 0, shown: 1 });
    expect(nextExploreStep(neuron, 'layer', SIZES, 3)).toEqual({ row: 0, shown: 2 });
    expect(nextExploreStep({ row: 0, shown: 2 }, 'layer', SIZES, 3)).toEqual({ row: 0, shown: 4 });
    expect(nextExploreStep(neuron, 'network', SIZES, 3)).toEqual({ row: 0, shown: 5 });
    expect(nextExploreStep({ row: 0, shown: 5 }, 'layer', SIZES, 3)).toEqual({ row: 1, shown: 2 });
    expect(nextExploreStep({ row: 2, shown: 5 }, 'neuron', SIZES, 3)).toEqual({ row: 0, shown: 1 });
  });

  const nn: NeuralNetwork = {
    ...defaultNeuralNetwork(),
    inputs: ['i1', 'i2'],
    hiddenNeurons: [['h1']],
    outputs: ['o1'],
    weights: [[[2], [-1]], [[0.5]]],
    biases: [[1], [0]],
    activation: 'relu',
  };

  it('shows the values computed so far for the row, and the next neuron', () => {
    const view = exploreView(nn, ['3', '1,5'], { row: 0, shown: 3 });
    expect([...view.values]).toEqual([
      ['i1', 3],
      ['i2', 1.5],
      ['h1', 5.5],
    ]);
    expect(view.last).toBe('h1');
    expect(view.next).toBe('o1');
    expect(exploreView(nn, ['x'], NN_EXPLORE_START).values.size).toBe(0);
  });

  it('writes how a neuron is computed', () => {
    expect(neuronFormula(nn, 'h1', 2, 'en')).toBe('h1 = relu(1 + 2 × i1 − i2)');
    expect(neuronFormula({ ...nn, activation: 'linear' }, 'o1', 2, 'de')).toBe('o1 = 0,5 × h1');
    expect(neuronFormula(nn, 'i1', 2, 'en', 1.5)).toBe('i1 = 1.5');
  });

  it('keeps the step when test data changes, on the last row if its row is gone', () => {
    const store = useLabStore.getState();
    store.setNnExploreRows([['1'], ['2'], ['3']]);
    store.setNnExploreStep({ row: 2, shown: 1 });
    store.setNnExploreRows([['1'], ['2']]);
    expect(useLabStore.getState().nnExploreStep).toEqual({ row: 1, shown: 1 });
  });
});

describe('learning from training data', () => {
  /** The program's network i1 → o1, to learn o1 = 2 × i1 + 1. */
  const start = () => {
    const store = useLabStore.getState();
    store.setRobotPlatform('xNN');
    store.resetNnTraining();
    store.setNeuralNetwork({ ...defaultNeuralNetwork(), learningRate: 0.1 });
    store.setNnTrainingRows([
      ['0', '1'],
      ['1', '3'],
      ['2', '5'],
    ]);
  };

  it('trains epochs, then a reset restores the network from before', () => {
    start();
    const before = useLabStore.getState().neuralNetwork;
    useLabStore.getState().trainNnEpochs(500);
    const { neuralNetwork, nnTraining } = useLabStore.getState();
    expect(neuralNetwork.weights[0]?.[0]?.[0]).toBeCloseTo(2, 2);
    expect(neuralNetwork.biases[0]?.[0]).toBeCloseTo(1, 2);
    expect(nnTraining.epoch).toBe(500);
    expect(nnTraining.snapshots[0]?.network).toBe(before);
    expect(nnTraining.snapshots.at(-1)?.loss).toBeLessThan(1e-4);

    useLabStore.getState().resetNnTraining();
    expect(useLabStore.getState().neuralNetwork.weights).toEqual(before.weights);
    expect(useLabStore.getState().nnTraining.snapshots).toEqual([]);
  });

  it('trains row by row, counting an epoch per pass over the rows', () => {
    start();
    const store = useLabStore.getState();
    store.trainNnRow();
    store.trainNnRow();
    expect(useLabStore.getState().nnTraining).toMatchObject({ row: 2, epoch: 0 });
    store.trainNnRow();
    expect(useLabStore.getState().nnTraining).toMatchObject({ row: 0, epoch: 1 });
    expect(useLabStore.getState().nnTraining.snapshots).toHaveLength(2);
  });

  it("makes the trained network the program's when a run stops", () => {
    start();
    const store = useLabStore.getState();
    store.setNnTrainingRunning(true);
    const trained = { ...useLabStore.getState().neuralNetwork, biases: [[0.5]] };
    store.setNnTrainingProgress({ network: trained, epoch: 3, snapshots: [] });
    expect(useLabStore.getState().neuralNetwork.biases).toEqual([[0]]);
    store.setNnTabMode('define');
    expect(useLabStore.getState().nnTraining.running).toBe(false);
    expect(useLabStore.getState().neuralNetwork.biases).toEqual([[0.5]]);
  });

  it('keeps the first and the latest snapshots when thinning them out', () => {
    let snapshots: NnSnapshot[] = [];
    const network = defaultNeuralNetwork();
    for (let epoch = 0; epoch <= 1000; epoch++) {
      snapshots = withSnapshot(snapshots, { epoch, loss: 0, network });
    }
    expect(snapshots.length).toBeLessThanOrEqual(NN_MAX_SNAPSHOTS);
    expect(snapshots[0]?.epoch).toBe(0);
    expect(snapshots.at(-1)?.epoch).toBe(1000);
  });
});
