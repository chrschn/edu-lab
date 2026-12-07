/** Explore mode: stepping through the network for one row of test data after another. */
import {
  forward,
  neuralNetworkLayers,
  neuronBias,
  neuronWeight,
  parseNnNumber,
} from '@edulab/core-ast';
import type { NeuronValues } from '@edulab/core-ast';
import type { NeuralNetwork } from '@edulab/protocol';
import { formatNnValue } from './nn_layout.js';

/** How far the next step goes: the whole network, the next layer or the next neuron. */
export type NnExploreAction = 'network' | 'layer' | 'neuron';

/** The test data row being explored, and how many neurons (in layer order) show their value. */
export interface NnExploreStep {
  row: number;
  shown: number;
}

export const NN_EXPLORE_START: NnExploreStep = { row: 0, shown: 0 };

/** The step after `step`; once every neuron shows its value, the next step starts the next row. */
export function nextExploreStep(
  step: NnExploreStep,
  action: NnExploreAction,
  layerSizes: readonly number[],
  rowCount: number,
): NnExploreStep {
  const total = layerSizes.reduce((sum, size) => sum + size, 0);
  const rowDone = step.shown >= total;
  const row = rowDone ? (step.row + 1) % Math.max(1, rowCount) : step.row;
  const from = rowDone ? 0 : step.shown;
  switch (action) {
    case 'network':
      return { row, shown: total };
    case 'neuron':
      return { row, shown: from + 1 };
    case 'layer': {
      let end = 0;
      for (const size of layerSizes) {
        end += size;
        if (end > from) break;
      }
      return { row, shown: end };
    }
  }
}

/** The input values of `row`, by input name; empty or invalid cells count as 0. */
export function exploreInputs(nn: NeuralNetwork, row: readonly string[] | undefined): NeuronValues {
  return new Map(nn.inputs.map((name, i) => [name, parseNnNumber(row?.[i] ?? '') ?? 0]));
}

/** How the neuron's value is computed, e.g. `h1 = tanh(0.5 + 2 × i1 − i2)`; an input's is `value`. */
export function neuronFormula(
  nn: NeuralNetwork,
  name: string,
  precision: number,
  locale: string,
  value = 0,
): string {
  const layers = neuralNetworkLayers(nn);
  const layer = layers.findIndex((neurons) => neurons.includes(name));
  const format = (n: number) => formatNnValue(n, precision, locale);
  if (layer <= 0) return `${name} = ${format(value)}`;
  const terms: string[] = [];
  const bias = neuronBias(nn, name) ?? 0;
  if (bias !== 0) terms.push(format(bias));
  for (const source of layers[layer - 1] ?? []) {
    const weight = neuronWeight(nn, source, name) ?? 0;
    if (weight === 0) continue;
    const size = Math.abs(weight);
    const term = size === 1 ? source : `${format(size)} × ${source}`;
    if (terms.length === 0) terms.push(weight < 0 ? `−${term}` : term);
    else terms.push(weight < 0 ? `− ${term}` : `+ ${term}`);
  }
  const sum = terms.length > 0 ? terms.join(' ') : '0';
  return `${name} = ${nn.activation === 'linear' ? sum : `${nn.activation}(${sum})`}`;
}

/** What Explore shows: the values computed so far and where the stepping is. */
export interface NnExploreView {
  values: NeuronValues;
  /** The neuron computed last, whose incoming connections are highlighted. */
  last: string | undefined;
  /** The neuron the next neuron step computes, once stepping has begun. */
  next: string | undefined;
}

/** The view of `step` on the test data `row`. */
export function exploreView(
  nn: NeuralNetwork,
  row: readonly string[] | undefined,
  step: NnExploreStep,
): NnExploreView {
  const all = forward(nn, exploreInputs(nn, row));
  const neurons = neuralNetworkLayers(nn).flat();
  const shown = neurons.slice(0, step.shown);
  return {
    values: new Map(shown.map((name) => [name, all.get(name) ?? 0])),
    last: shown.at(-1),
    next: step.shown > 0 ? neurons[step.shown] : undefined,
  };
}
