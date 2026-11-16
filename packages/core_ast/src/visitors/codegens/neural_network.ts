import type { NeuralNetworkDefinition } from '../../ast/nodes.js';

/** Neuron names per layer, from the inputs to the outputs. */
export function neuralNetworkLayers(nn: NeuralNetworkDefinition): string[][] {
  const layers: string[][] = [nn.inputs];
  // `weights[l]` connects layer `l` to `l + 1`; hidden neurons are named `h<layer>n<neuron>`.
  for (let l = 0; l < nn.weights.length - 1; l++) {
    const size = nn.weights[l]?.[0]?.length ?? 0;
    layers.push(
      l === nn.weights.length - 2
        ? nn.outputs
        : Array.from({ length: size }, (_, j) => `h${l + 1}n${j + 1}`),
    );
  }
  return layers;
}

/** A neuron outside the input layer: its bias and its weighted inputs. */
export interface NeuralNetworkUnit {
  neuron: string;
  bias: number;
  inputs: Array<{ neuron: string; weight: number }>;
}

/** The neurons of all layers, and the units that compute the hidden and output neurons in order. */
export function neuralNetworkUnits(nn: NeuralNetworkDefinition): {
  neurons: string[];
  units: NeuralNetworkUnit[];
} {
  const layers = neuralNetworkLayers(nn);
  const units = layers.slice(1).flatMap((layer, l) =>
    layer.map((neuron, t) => ({
      neuron,
      bias: nn.biases[l + 1]?.[t] ?? 0,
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
  return [
    `____b_${unit.neuron}`,
    ...unit.inputs.map((i) => `____${i.neuron} * ____w_${i.neuron}_${unit.neuron}`),
  ].join(' + ');
}
