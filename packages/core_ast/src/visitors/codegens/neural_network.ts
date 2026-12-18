import type { NeuralNetwork } from '@edulab/protocol';
import { forEachNode } from '../../ast/children.js';
import type { NepoNodeKind, NepoProgram } from '../../ast/nodes.js';
import { neuralNetworkLayers } from '../../neural_network/nn_model.js';
import { safeIdentifier } from './safe_codegen.js';

/** Node kinds of the neural network blocks. */
const NN_NODE_KINDS: ReadonlySet<NepoNodeKind> = new Set<NepoNodeKind>([
  'NnStepStmt',
  'NnSetInputNeuronStmt',
  'NnSetWeightStmt',
  'NnSetBiasStmt',
  'NnGetOutputNeuronExpr',
  'NnGetWeightExpr',
  'NnGetBiasExpr',
]);

/** Whether `program` has enabled neural network blocks. */
export function usesNeuralNetworkBlocks(program: NepoProgram): boolean {
  let used = false;
  forEachNode(program, (node) => {
    if (NN_NODE_KINDS.has(node.kind)) used = true;
  });
  return used;
}

/**
 * The network the program runs: its own one if it has neural network blocks and the network has
 * inputs and outputs, else undefined, so programs without them carry no network code.
 */
export function runnableNeuralNetwork(program: NepoProgram): NeuralNetwork | undefined {
  const nn = program.neuralNetwork;
  if (!nn || nn.inputs.length === 0 || nn.outputs.length === 0) return undefined;
  return usesNeuralNetworkBlocks(program) ? nn : undefined;
}

/** A neuron outside the input layer: its bias and its weighted inputs. */
export interface NeuralNetworkUnit {
  neuron: string;
  bias: number;
  inputs: Array<{ neuron: string; weight: number }>;
}

/** The neurons of all layers, and the units that compute the hidden and output neurons in order. */
export function neuralNetworkUnits(nn: NeuralNetwork): {
  neurons: string[];
  units: NeuralNetworkUnit[];
} {
  const layers = neuralNetworkLayers(nn);
  const units = layers.slice(1).flatMap((layer, l) =>
    layer.map((neuron, t) => ({
      neuron,
      bias: nn.biases[l]?.[t] ?? 0,
      inputs: layers[l].map((source, s) => ({
        neuron: source,
        weight: nn.weights[l]?.[s]?.[t] ?? 0,
      })),
    })),
  );
  return { neurons: layers.flat(), units };
}

/** The weighted sum that a unit computes before its activation, with NEPO variable names. */
export function neuralNetworkSum(unit: NeuralNetworkUnit): string {
  const target = safeIdentifier(unit.neuron);
  return [
    `____b_${target}`,
    ...unit.inputs.map((i) => {
      const src = safeIdentifier(i.neuron);
      return `____${src} * ____w_${src}_${target}`;
    }),
  ].join(' + ');
}
