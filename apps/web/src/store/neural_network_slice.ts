/** The xNN tab's own state: its mode, and the data of Explore and Learn, which isn't saved. */
import { nnLoss, trainedNetwork } from '@edulab/core-ast';
import type { NeuralNetwork } from '@edulab/protocol';
import type { NnExploreStep } from '../extensions/neural_network/nn_explore.js';
import { NN_EXPLORE_START } from '../extensions/neural_network/nn_explore.js';
import type {
  NnParam,
  NnSnapshot,
  NnTrainingProgress,
} from '../extensions/neural_network/nn_learn.js';
import {
  sameNeurons,
  startSnapshot,
  trainEpochs,
  trainingExamples,
  withSnapshot,
} from '../extensions/neural_network/nn_learn.js';
import type { LabSlice } from './lab_state.js';

/** What the xNN tab shows: the network to edit, computing test data, or learning. */
export type NnTabMode = 'define' | 'explore' | 'learn';

/** Where training is; it starts with the first training step after a reset. */
export interface NnTraining {
  epoch: number;
  /** The row the next single-row step trains on. */
  row: number;
  snapshots: NnSnapshot[];
  /** The network before training, which a reset restores; null before the first step. */
  original: NeuralNetwork | null;
  /** While training runs, the network so far; it becomes the program's when training stops. */
  network: NeuralNetwork | null;
  running: boolean;
}

const NO_TRAINING: NnTraining = {
  epoch: 0,
  row: 0,
  snapshots: [],
  original: null,
  network: null,
  running: false,
};

export interface NeuralNetworkSlice {
  nnTabMode: NnTabMode;
  /** Rows of input values as typed, one cell per input neuron in order. */
  nnExploreRows: string[][];
  nnExploreStep: NnExploreStep;
  /** Rows of input values followed by the wanted output values, as typed. */
  nnTrainingRows: string[][];
  nnTraining: NnTraining;
  /** How many epochs one press of "Train" runs. */
  nnEpochsToTrain: number;
  /** The weight or bias whose course Learn charts. */
  nnSelectedParam: NnParam | null;
  setNnTabMode: (mode: NnTabMode) => void;
  /** Replaces the test data; the step stays, on the last row if its row is gone. */
  setNnExploreRows: (rows: string[][]) => void;
  setNnExploreStep: (step: NnExploreStep) => void;
  setNnTrainingRows: (rows: string[][]) => void;
  setNnEpochsToTrain: (epochs: number) => void;
  selectNnParam: (param: NnParam | null) => void;
  /** Trains on the next row of the training data. */
  trainNnRow: () => void;
  /** Trains `count` epochs on all rows of the training data. */
  trainNnEpochs: (count: number) => void;
  /** Takes over training progress made while running. */
  setNnTrainingProgress: (progress: NnTrainingProgress) => void;
  /** Starts or stops a run; stopping makes the trained network the program's. */
  setNnTrainingRunning: (running: boolean) => void;
  /** Stops training, restores the network from before it and clears the charts. */
  resetNnTraining: () => void;
}

export const createNeuralNetworkSlice: LabSlice<NeuralNetworkSlice> = (set, get) => {
  /** The training so far, started from the program's network if it hasn't started. */
  const progress = (): NnTrainingProgress & { original: NeuralNetwork } => {
    const { nnTraining, neuralNetwork, nnTrainingRows } = get();
    const network = nnTraining.network ?? neuralNetwork;
    if (nnTraining.original) return { ...nnTraining, network, original: nnTraining.original };
    const examples = trainingExamples(network, nnTrainingRows);
    return { network, epoch: 0, snapshots: [startSnapshot(network, examples)], original: network };
  };

  return {
    nnTabMode: 'define',
    nnExploreRows: [[], [], []],
    nnExploreStep: NN_EXPLORE_START,
    nnTrainingRows: [[], [], []],
    nnTraining: NO_TRAINING,
    nnEpochsToTrain: 1000,
    nnSelectedParam: null,
    setNnTabMode: (nnTabMode) => {
      // Training only runs while Learn shows it.
      if (nnTabMode !== 'learn') get().setNnTrainingRunning(false);
      set({ nnTabMode });
    },
    setNnExploreRows: (nnExploreRows) =>
      set((state) => ({
        nnExploreRows,
        nnExploreStep: {
          ...state.nnExploreStep,
          row: Math.min(state.nnExploreStep.row, Math.max(0, nnExploreRows.length - 1)),
        },
      })),
    setNnExploreStep: (nnExploreStep) => set({ nnExploreStep }),
    setNnTrainingRows: (nnTrainingRows) =>
      set((state) => ({
        nnTrainingRows,
        nnTraining: {
          ...state.nnTraining,
          row: state.nnTraining.row < nnTrainingRows.length ? state.nnTraining.row : 0,
        },
      })),
    setNnEpochsToTrain: (nnEpochsToTrain) => set({ nnEpochsToTrain }),
    selectNnParam: (nnSelectedParam) => set({ nnSelectedParam }),
    trainNnRow: () => {
      const { nnTraining, nnTrainingRows } = get();
      const current = progress();
      const examples = trainingExamples(current.network, nnTrainingRows);
      const example = examples[nnTraining.row];
      if (!example) return;
      const network = trainedNetwork(current.network, [example]);
      const row = (nnTraining.row + 1) % examples.length;
      // A pass over all rows counts as an epoch.
      const epoch = row === 0 ? current.epoch + 1 : current.epoch;
      const snapshots =
        row === 0
          ? withSnapshot(current.snapshots, { epoch, loss: nnLoss(network, examples), network })
          : current.snapshots;
      set({
        nnTraining: { ...nnTraining, row, epoch, snapshots, original: current.original },
      });
      get().setNeuralNetwork(network);
    },
    trainNnEpochs: (count) => {
      const current = progress();
      const examples = trainingExamples(current.network, get().nnTrainingRows);
      const end = current.epoch + count;
      const trained = trainEpochs(current, examples, (epoch) => epoch < end);
      set((state) => ({
        nnTraining: {
          ...state.nnTraining,
          ...trained,
          row: 0,
          network: null,
          original: current.original,
        },
      }));
      get().setNeuralNetwork(trained.network);
    },
    setNnTrainingProgress: (trained) => {
      const { original } = progress();
      set((state) => ({ nnTraining: { ...state.nnTraining, ...trained, row: 0, original } }));
    },
    setNnTrainingRunning: (running) => {
      const { nnTraining } = get();
      if (running === nnTraining.running) return;
      if (running) {
        const current = progress();
        set({ nnTraining: { ...nnTraining, ...current, running: true } });
        return;
      }
      set({ nnTraining: { ...nnTraining, network: null, running: false } });
      if (nnTraining.network) get().setNeuralNetwork(nnTraining.network);
    },
    resetNnTraining: () => {
      const { nnTraining, neuralNetwork } = get();
      set({ nnTraining: NO_TRAINING });
      const { original } = nnTraining;
      // A network reshaped since training started keeps its shape; only the charts clear.
      if (original && sameNeurons(original, neuralNetwork)) {
        get().setNeuralNetwork({ ...original, learningRate: neuralNetwork.learningRate });
      }
    },
  };
};
