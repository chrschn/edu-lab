/*
 * Based on the TensorFlow Playground (https://github.com/tensorflow/playground),
 * Copyright 2016 Google Inc. All Rights Reserved. Licensed under the Apache License, Version 2.0.
 * Changed by EDU Lab: rewritten in TypeScript, from the Open Roberta Lab's port.
 */
import type { NeuralNetwork } from '@edulab/protocol';
import { NN_MAX_HIDDEN_LAYERS, NN_MAX_LAYER_SIZE } from '@edulab/protocol';
import { NN_ACTIVATIONS } from './activations.js';

/** Where a neuron sits: its layer (0 is the input layer) and its index in that layer. */
export interface NeuronPosition {
  layer: number;
  index: number;
}

/** Values of the neurons by name. */
export type NeuronValues = Map<string, number>;

/** The network of a new program: one input connected to one output. */
export function defaultNeuralNetwork(): NeuralNetwork {
  return {
    inputs: ['i1'],
    hiddenNeurons: [],
    outputs: ['o1'],
    weights: [[[1]]],
    biases: [[0]],
    activation: 'linear',
    learningRate: 0.03,
  };
}

/** Neuron names per layer, from the inputs to the outputs. */
export function neuralNetworkLayers(nn: NeuralNetwork): string[][] {
  return [nn.inputs, ...nn.hiddenNeurons, nn.outputs];
}

/** Names of all neurons, from the inputs to the outputs. */
export function neuronNames(nn: NeuralNetwork): string[] {
  return neuralNetworkLayers(nn).flat();
}

/** The position of the neuron `name`, or undefined if the network has none. */
export function findNeuron(nn: NeuralNetwork, name: string): NeuronPosition | undefined {
  const layers = neuralNetworkLayers(nn);
  for (let layer = 0; layer < layers.length; layer++) {
    const index = layers[layer]?.indexOf(name) ?? -1;
    if (index >= 0) return { layer, index };
  }
  return undefined;
}

/** The weight from `from` to `to`, or undefined unless they are neurons of adjacent layers. */
export function neuronWeight(nn: NeuralNetwork, from: string, to: string): number | undefined {
  const source = findNeuron(nn, from);
  const target = findNeuron(nn, to);
  if (!source || !target || target.layer !== source.layer + 1) return undefined;
  return nn.weights[source.layer]?.[source.index]?.[target.index] ?? 0;
}

/** The bias of `name`, or undefined unless it is a hidden or output neuron. */
export function neuronBias(nn: NeuralNetwork, name: string): number | undefined {
  const position = findNeuron(nn, name);
  if (!position || position.layer === 0) return undefined;
  return nn.biases[position.layer - 1]?.[position.index] ?? 0;
}

/** `nn` with the weight from `from` to `to` set, or `nn` itself if there is no such link. */
export function withNeuronWeight(
  nn: NeuralNetwork,
  from: string,
  to: string,
  value: number,
): NeuralNetwork {
  if (neuronWeight(nn, from, to) === undefined) return nn;
  return withWeights(nn, (f, t, weight) => (f === from && t === to ? value : weight));
}

/** `nn` with the bias of `name` set, or `nn` itself if it has no bias. */
export function withNeuronBias(nn: NeuralNetwork, name: string, value: number): NeuralNetwork {
  if (neuronBias(nn, name) === undefined) return nn;
  return withBiases(nn, (n, bias) => (n === name ? value : bias));
}

/**
 * Runs the network forward from `inputs` (missing inputs are 0), through layer `lastLayer`
 * (default: the output layer), and returns the value of every neuron computed so far.
 */
export function forward(
  nn: NeuralNetwork,
  inputs: ReadonlyMap<string, number>,
  lastLayer?: number,
): NeuronValues {
  const layers = neuralNetworkLayers(nn);
  const activation = NN_ACTIVATIONS[nn.activation];
  const values: NeuronValues = new Map(nn.inputs.map((name) => [name, inputs.get(name) ?? 0]));
  const end = Math.min(lastLayer ?? layers.length - 1, layers.length - 1);
  for (let l = 1; l <= end; l++) {
    const sources = layers[l - 1] ?? [];
    layers[l]?.forEach((name, t) => {
      let sum = nn.biases[l - 1]?.[t] ?? 0;
      sources.forEach((source, s) => {
        sum += (values.get(source) ?? 0) * (nn.weights[l - 1]?.[s]?.[t] ?? 0);
      });
      values.set(name, activation.output(sum));
    });
  }
  return values;
}

/** `nn` with its weights mapped by `fn`, given the names of both neurons of each link. */
function withWeights(
  nn: NeuralNetwork,
  fn: (from: string, to: string, weight: number) => number,
): NeuralNetwork {
  return withLayers(nn, neuralNetworkLayers(nn), fn);
}

/** `nn` with its biases mapped by `fn`, given the neuron's name. */
function withBiases(nn: NeuralNetwork, fn: (name: string, bias: number) => number): NeuralNetwork {
  const layers = neuralNetworkLayers(nn);
  return {
    ...nn,
    biases: layers
      .slice(1)
      .map((layer, l) => layer.map((name, t) => fn(name, nn.biases[l]?.[t] ?? 0))),
  };
}

/**
 * `nn` with the neuron layers `layers`. Weights and biases stay with the neurons they belong
 * to; links and neurons that are new start at 0. `weightFn` may change each weight.
 */
function withLayers(
  nn: NeuralNetwork,
  layers: string[][],
  weightFn: (from: string, to: string, weight: number) => number = (_f, _t, w) => w,
): NeuralNetwork {
  return {
    ...nn,
    inputs: layers[0] ?? [],
    hiddenNeurons: layers.slice(1, -1),
    outputs: layers.at(-1) ?? [],
    weights: layers
      .slice(0, -1)
      .map((sources, l) =>
        sources.map((from) =>
          (layers[l + 1] ?? []).map((to) => weightFn(from, to, neuronWeight(nn, from, to) ?? 0)),
        ),
      ),
    biases: layers.slice(1).map((layer) => layer.map((name) => neuronBias(nn, name) ?? 0)),
  };
}

/** The prefix of default names of new neurons in layer `layer` of `layerCount` layers. */
function defaultNamePrefix(layer: number, layerCount: number): string {
  if (layer === 0) return 'i';
  return layer === layerCount - 1 ? 'o' : `h${layer}n`;
}

/** The first default name with `prefix` not in `used`, which it is then added to. */
function claimUnusedName(used: Set<string>, prefix: string): string {
  for (let i = 1; ; i++) {
    const name = `${prefix}${i}`;
    if (!used.has(name)) {
      used.add(name);
      return name;
    }
  }
}

/**
 * `nn` with `size` neurons in layer `layer` (0 is the input layer), adding neurons with default
 * names or removing the last ones. Sizes are clamped to 1 to {@link NN_MAX_LAYER_SIZE}.
 */
export function withLayerSize(nn: NeuralNetwork, layer: number, size: number): NeuralNetwork {
  const layers = neuralNetworkLayers(nn).map((names) => [...names]);
  const names = layers[layer];
  if (!names) return nn;
  const target = Math.max(1, Math.min(NN_MAX_LAYER_SIZE, Math.round(size)));
  const used = new Set(neuronNames(nn));
  const prefix = defaultNamePrefix(layer, layers.length);
  while (names.length < target) names.push(claimUnusedName(used, prefix));
  names.length = target;
  return withLayers(nn, layers);
}

/** `nn` with a new hidden layer of two neurons before the outputs, unless it has the most. */
export function withHiddenLayerAdded(nn: NeuralNetwork): NeuralNetwork {
  if (nn.hiddenNeurons.length >= NN_MAX_HIDDEN_LAYERS) return nn;
  const used = new Set(neuronNames(nn));
  const prefix = `h${nn.hiddenNeurons.length + 1}n`;
  const added = [claimUnusedName(used, prefix), claimUnusedName(used, prefix)];
  return withLayers(nn, [nn.inputs, ...nn.hiddenNeurons, added, nn.outputs]);
}

/** `nn` without its last hidden layer, if it has one. */
export function withHiddenLayerRemoved(nn: NeuralNetwork): NeuralNetwork {
  if (nn.hiddenNeurons.length === 0) return nn;
  return withLayers(nn, [nn.inputs, ...nn.hiddenNeurons.slice(0, -1), nn.outputs]);
}

/** `nn` with the neuron `oldName` renamed to `newName`. */
export function withNeuronRenamed(
  nn: NeuralNetwork,
  oldName: string,
  newName: string,
): NeuralNetwork {
  const rename = (layer: string[]) => layer.map((name) => (name === oldName ? newName : name));
  // Weights and biases are stored by position, so they move with the neuron.
  return {
    ...nn,
    inputs: rename(nn.inputs),
    hiddenNeurons: nn.hiddenNeurons.map(rename),
    outputs: rename(nn.outputs),
  };
}

/** `nn` with its weights and biases rounded to whole numbers. */
export function withRoundedValues(nn: NeuralNetwork): NeuralNetwork {
  return withBiases(
    withWeights(nn, (_from, _to, weight) => Math.round(weight)),
    (_name, bias) => Math.round(bias),
  );
}

/** `nn` with every weight and bias drawn uniformly from `min` to `max`. */
export function withRandomValues(
  nn: NeuralNetwork,
  min: number,
  max: number,
  random: () => number = Math.random,
): NeuralNetwork {
  const draw = () => min + random() * (max - min);
  return withBiases(
    withWeights(nn, () => draw()),
    () => draw(),
  );
}
