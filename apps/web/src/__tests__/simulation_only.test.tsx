// @vitest-environment jsdom
import type { BlocklyWorkspaceState } from '@edulab/core-ast';
import { blocksRobotRun, defaultNeuralNetwork, withLayerSize } from '@edulab/core-ast';
import { t } from '@edulab/i18n';
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runProgramOnRobot } from '../hardware/hardware_runner.js';
import { TransportUnsupportedDialog } from '../hardware/transport_unsupported_dialog.js';
import { useLabStore } from '../store/use_lab_store.js';

// Tells React that `act` drives the rendering.
Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

/** A program that speaks, which EV3 (Pybricks) can't. */
const SPEAKING: BlocklyWorkspaceState = {
  blocks: {
    languageVersion: 0,
    blocks: [
      {
        type: 'robControls_start',
        id: 'start',
        x: 0,
        y: 0,
        next: {
          block: {
            type: 'robActions_sayText',
            id: 'say',
            inputs: { OUT: { block: { type: 'text', id: 'hello', fields: { TEXT: 'Hello' } } } },
          },
        },
      },
    ],
  },
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  act(() => root.render(<TransportUnsupportedDialog />));
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  useLabStore.getState().setTransportProblem(null);
});

function buttons(): string[] {
  return [...container.querySelectorAll('button')].map((button) => button.textContent);
}

function click(text: string): void {
  const button = [...container.querySelectorAll('button')].find((b) => b.textContent === text);
  expect(button).toBeDefined();
  act(() => button?.click());
}

describe('robots that run only in the simulation', () => {
  it('offer to open the program of xNN for a real EV3', () => {
    useLabStore.getState().setRobotPlatform('xNN');
    act(() => runProgramOnRobot());
    expect(useLabStore.getState().transportProblem).toBe('SIMULATION_ONLY');
    expect(container.querySelector('.edu-modal-header')?.textContent).toBe(
      t('SIMULATION_ONLY_TITLE', { robot: useLabStore.getState().manifest.displayName }),
    );
    expect(buttons()).toEqual([
      t('BUTTON_CANCEL'),
      t('SIMULATION_ONLY_CONVERT', { robot: 'EV3 (ev3dev)' }),
      t('SIMULATION_ONLY_CONVERT', { robot: 'EV3 (Pybricks)' }),
    ]);
  });

  it('keep the program, its name, configuration and network when converted', () => {
    const store = useLabStore.getState();
    store.setRobotPlatform('xNN');
    const neuralNetwork = withLayerSize(defaultNeuralNetwork(), 0, 2);
    useLabStore.getState().setNeuralNetwork(neuralNetwork);
    useLabStore.getState().updateWorkspaceState(SPEAKING);
    useLabStore.getState().setProgramName('Talker');
    const { configuration } = useLabStore.getState();

    act(() => runProgramOnRobot());
    click(t('SIMULATION_ONLY_CONVERT', { robot: 'EV3 (Pybricks)' }));

    const converted = useLabStore.getState();
    expect(converted.transportProblem).toBeNull();
    expect(converted.robotId).toBe('ev3pybricks');
    expect(converted.programName).toBe('Talker');
    expect(converted.configuration).toEqual({ ...configuration, robot: 'ev3pybricks' });
    expect(converted.activeExtensions).toContain('nn');
    expect(converted.neuralNetwork).toEqual(neuralNetwork);
    expect(converted.statusToast).toMatchObject({ kind: 'success' });
    expect(new URL(window.location.href).searchParams.get('loadSystem')).toBe('ev3pybricks');
    // The block Pybricks can't run stays, and validation keeps it from running.
    const say = converted.workspaceState.blocks.blocks[0]?.next?.block;
    expect(say?.type).toBe('robActions_sayText');
    expect(converted.diagnostics.some((d) => d.blockId === say?.id && blocksRobotRun(d))).toBe(
      true,
    );
  });

  it('only explain it for robots without one to convert to', () => {
    useLabStore.getState().setRobotPlatform('rcj');
    act(() => runProgramOnRobot());
    expect(useLabStore.getState().transportProblem).toBe('SIMULATION_ONLY');
    expect(buttons()).toEqual([t('BUTTON_CLOSE')]);
    click(t('BUTTON_CLOSE'));
    expect(useLabStore.getState().transportProblem).toBeNull();
  });
});
