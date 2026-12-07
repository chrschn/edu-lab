/** Learn mode: training the network on rows of inputs and wanted outputs. */
import {
  neuralNetworkLayers,
  neuronBias,
  neuronWeight,
  nnLoss,
  parseNnNumber,
  trainedNetwork,
} from '@edulab/core-ast';
import type { NnExample } from '@edulab/core-ast';
import type { NeuralNetwork } from '@edulab/protocol';

/** A weight or bias whose course the chart shows. */
export type NnParam = { kind: 'weight'; from: string; to: string } | { kind: 'bias'; name: string };

/** The network after an epoch, and its loss on the training data. */
export interface NnSnapshot {
  epoch: number;
  loss: number;
  network: NeuralNetwork;
}

/** How far training got: the network so far, its epochs and their snapshots. */
export interface NnTrainingProgress {
  network: NeuralNetwork;
  epoch: number;
  snapshots: NnSnapshot[];
}

/** The charts keep at most this many snapshots, spread over all epochs. */
export const NN_MAX_SNAPSHOTS = 400;

/** `snapshots` with `snapshot` added; past the limit every second older one is dropped. */
export function withSnapshot(snapshots: readonly NnSnapshot[], snapshot: NnSnapshot): NnSnapshot[] {
  const all = [...snapshots, snapshot];
  if (all.length <= NN_MAX_SNAPSHOTS) return all;
  return [...all.slice(0, -1).filter((_, i) => i % 2 === 0), snapshot];
}

/** The rows as numbers, inputs first, then wanted outputs; empty or invalid cells are 0. */
export function trainingExamples(nn: NeuralNetwork, rows: readonly string[][]): NnExample[] {
  const columns = nn.inputs.length + nn.outputs.length;
  return rows.map((row) =>
    Array.from({ length: columns }, (_, i) => parseNnNumber(row[i] ?? '') ?? 0),
  );
}

/** The first snapshot of a training: the network before it. */
export function startSnapshot(nn: NeuralNetwork, examples: readonly NnExample[]): NnSnapshot {
  return { epoch: 0, loss: nnLoss(nn, examples), network: nn };
}

/** `progress` after training epochs on all `examples` as long as `more` says so. */
export function trainEpochs(
  progress: NnTrainingProgress,
  examples: readonly NnExample[],
  more: (epoch: number) => boolean,
): NnTrainingProgress {
  let { network, epoch, snapshots } = progress;
  while (examples.length > 0 && more(epoch)) {
    network = trainedNetwork(network, examples);
    epoch++;
    snapshots = withSnapshot(snapshots, { epoch, loss: nnLoss(network, examples), network });
  }
  return { network, epoch, snapshots };
}

/** The weight or bias `param` names, or undefined if the network has no such one. */
export function paramValue(nn: NeuralNetwork, param: NnParam): number | undefined {
  return param.kind === 'weight'
    ? neuronWeight(nn, param.from, param.to)
    : neuronBias(nn, param.name);
}

/** Whether both networks have the same neurons, so one's values fit the other. */
export function sameNeurons(a: NeuralNetwork, b: NeuralNetwork): boolean {
  return JSON.stringify(neuralNetworkLayers(a)) === JSON.stringify(neuralNetworkLayers(b));
}
