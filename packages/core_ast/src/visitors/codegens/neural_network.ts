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
