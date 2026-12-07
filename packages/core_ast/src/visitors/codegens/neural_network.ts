import type { NeuralNetwork } from '@edulab/protocol';

/** Neuron names per layer, from the inputs to the outputs. */
function neuralNetworkLayers(nn: NeuralNetwork): string[][] {
  return [nn.inputs, ...nn.hiddenNeurons, nn.outputs];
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
  return [
    `____b_${unit.neuron}`,
    ...unit.inputs.map((i) => `____${i.neuron} * ____w_${i.neuron}_${unit.neuron}`),
  ].join(' + ');
}
