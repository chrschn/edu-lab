/** The xNN tab's own state: its mode and the test data of Explore, which isn't saved. */
import type { NnExploreStep } from '../extensions/neural_network/nn_explore.js';
import { NN_EXPLORE_START } from '../extensions/neural_network/nn_explore.js';
import type { LabSlice } from './lab_state.js';

/** What the xNN tab shows: the network to edit, or the network computing test data. */
export type NnTabMode = 'define' | 'explore';

export interface NeuralNetworkSlice {
  nnTabMode: NnTabMode;
  /** Rows of input values as typed, one cell per input neuron in order. */
  nnExploreRows: string[][];
  nnExploreStep: NnExploreStep;
  setNnTabMode: (mode: NnTabMode) => void;
  /** Replaces the test data; the step stays, on the last row if its row is gone. */
  setNnExploreRows: (rows: string[][]) => void;
  setNnExploreStep: (step: NnExploreStep) => void;
}

export const createNeuralNetworkSlice: LabSlice<NeuralNetworkSlice> = (set) => ({
  nnTabMode: 'define',
  nnExploreRows: [[], [], []],
  nnExploreStep: NN_EXPLORE_START,
  setNnTabMode: (nnTabMode) => set({ nnTabMode }),
  setNnExploreRows: (nnExploreRows) =>
    set((state) => ({
      nnExploreRows,
      nnExploreStep: {
        ...state.nnExploreStep,
        row: Math.min(state.nnExploreStep.row, Math.max(0, nnExploreRows.length - 1)),
      },
    })),
  setNnExploreStep: (nnExploreStep) => set({ nnExploreStep }),
});
