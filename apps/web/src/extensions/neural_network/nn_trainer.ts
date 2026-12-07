/** Runs training in the background, a slice of epochs per animation frame. */
import { useLabStore } from '../../store/use_lab_store.js';
import { trainEpochs, trainingExamples } from './nn_learn.js';

/** Time per frame spent training, so that the page stays responsive. */
const FRAME_BUDGET_MS = 12;

/** Trains the chosen number of epochs, until done or paused. */
export function runNnTraining(): void {
  const store = useLabStore.getState();
  if (store.nnTraining.running) return;
  store.setNnTrainingRunning(true);
  const end = useLabStore.getState().nnTraining.epoch + store.nnEpochsToTrain;

  const frame = () => {
    const state = useLabStore.getState();
    const { nnTraining } = state;
    if (!nnTraining.running) return;
    // The learning rate may change while training runs.
    const network = {
      ...(nnTraining.network ?? state.neuralNetwork),
      learningRate: state.neuralNetwork.learningRate,
    };
    const examples = trainingExamples(network, state.nnTrainingRows);
    const deadline = performance.now() + FRAME_BUDGET_MS;
    const trained = trainEpochs(
      { network, epoch: nnTraining.epoch, snapshots: nnTraining.snapshots },
      examples,
      (epoch) => epoch < end && performance.now() < deadline,
    );
    state.setNnTrainingProgress(trained);
    if (trained.epoch >= end || examples.length === 0) state.setNnTrainingRunning(false);
    else requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
