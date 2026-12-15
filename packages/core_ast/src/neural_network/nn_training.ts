/*
 * Based on the TensorFlow Playground (https://github.com/tensorflow/playground),
 * Copyright 2016 Google Inc. All Rights Reserved. Licensed under the Apache License, Version 2.0.
 * Changed by EDU Lab: rewritten in TypeScript, from the Open Roberta Lab's port.
 */
/** Training a network with backpropagation on examples of inputs and wanted outputs. */
import type { NeuralNetwork } from '@edulab/protocol';
import { NN_ACTIVATIONS } from './activations.js';
import { neuralNetworkLayers } from './nn_model.js';

/** One training example: the input values, then the wanted output values, in neuron order. */
export type NnExample = readonly number[];

/** Every layer's values, and every layer's sums before the activation (none for the inputs). */
interface Pass {
  values: number[][];
  sums: number[][];
}

function forwardPass(nn: NeuralNetwork, sizes: readonly number[], inputs: NnExample): Pass {
  const activation = NN_ACTIVATIONS[nn.activation];
  const values = [Array.from({ length: sizes[0] ?? 0 }, (_, i) => inputs[i] ?? 0)];
  const sums: number[][] = [[]];
  for (let l = 1; l < sizes.length; l++) {
    const previous = values[l - 1] ?? [];
    const layerSums = Array.from({ length: sizes[l] ?? 0 }, (_, t) =>
      previous.reduce(
        (sum, value, s) => sum + value * (nn.weights[l - 1]?.[s]?.[t] ?? 0),
        nn.biases[l - 1]?.[t] ?? 0,
      ),
    );
    sums.push(layerSums);
    values.push(layerSums.map((sum) => activation.output(sum)));
  }
  return { values, sums };
}

/** The wanted outputs of `example`, which follow its inputs. */
function targets(nn: NeuralNetwork, example: NnExample): number[] {
  return nn.outputs.map((_, i) => example[nn.inputs.length + i] ?? 0);
}

/** The loss of `nn` on `examples`: half the squared error, summed over outputs and examples. */
export function nnLoss(nn: NeuralNetwork, examples: readonly NnExample[]): number {
  const sizes = neuralNetworkLayers(nn).map((layer) => layer.length);
  let loss = 0;
  for (const example of examples) {
    const outputs = forwardPass(nn, sizes, example).values.at(-1) ?? [];
    targets(nn, example).forEach((target, i) => {
      loss += 0.5 * ((outputs[i] ?? 0) - target) ** 2;
    });
  }
  return loss;
}

/**
 * `nn` after one step of gradient descent on `examples` (one epoch, or a single example): each
 * weight and bias moves against its error gradient, averaged over the examples, times the
 * network's learning rate.
 */
export function trainedNetwork(nn: NeuralNetwork, examples: readonly NnExample[]): NeuralNetwork {
  if (examples.length === 0) return nn;
  const sizes = neuralNetworkLayers(nn).map((layer) => layer.length);
  const activation = NN_ACTIVATIONS[nn.activation];
  const weightGrads = sizes
    .slice(1)
    .map((size, l) => Array.from({ length: sizes[l] ?? 0 }, () => new Array<number>(size).fill(0)));
  const biasGrads = sizes.slice(1).map((size) => new Array<number>(size).fill(0));

  for (const example of examples) {
    const { values, sums } = forwardPass(nn, sizes, example);
    const wanted = targets(nn, example);
    // The error's derivative by each neuron's output, from the outputs back to the first hidden layer.
    let outputDers = (values.at(-1) ?? []).map((value, i) => value - (wanted[i] ?? 0));
    for (let l = sizes.length - 1; l >= 1; l--) {
      const sumDers = outputDers.map((der, t) => der * activation.derivative(sums[l]?.[t] ?? 0));
      const previous = values[l - 1] ?? [];
      sumDers.forEach((der, t) => {
        const biasGrad = biasGrads[l - 1];
        if (biasGrad) biasGrad[t] = (biasGrad[t] ?? 0) + der;
        previous.forEach((value, s) => {
          const row = weightGrads[l - 1]?.[s];
          if (row) row[t] = (row[t] ?? 0) + der * value;
        });
      });
      outputDers = previous.map((_, s) =>
        sumDers.reduce((sum, der, t) => sum + der * (nn.weights[l - 1]?.[s]?.[t] ?? 0), 0),
      );
    }
  }

  const step = nn.learningRate / examples.length;
  return {
    ...nn,
    weights: weightGrads.map((matrix, l) =>
      matrix.map((row, s) => row.map((grad, t) => (nn.weights[l]?.[s]?.[t] ?? 0) - step * grad)),
    ),
    biases: biasGrads.map((layer, l) =>
      layer.map((grad, t) => (nn.biases[l]?.[t] ?? 0) - step * grad),
    ),
  };
}
