import { defaultNeuralNetwork } from '@edulab/core-ast';
import { describe, expect, it } from 'vitest';
import { useLabStore } from '../store/use_lab_store.js';

describe('the neural network of the program', () => {
  it('names network errors when it refuses to run, as no block shows them', () => {
    const store = useLabStore.getState();
    store.setRobotPlatform('xNN');
    store.updateWorkspaceState({
      blocks: {
        languageVersion: 0,
        blocks: [
          {
            type: 'robControls_start',
            id: 'start',
            next: { block: { type: 'robActions_nnstep', id: 'step' } },
          },
        ],
      },
    });
    useLabStore.getState().setNeuralNetwork({ ...defaultNeuralNetwork(), outputs: ['1o'] });
    useLabStore.getState().setSimRunning(true);
    expect(useLabStore.getState().simRunning).toBe(false);
    expect(useLabStore.getState().statusToast?.message).toContain('Rename: 1o.');
  });
});
