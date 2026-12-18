// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DRAWER_PANELS } from '../components/panels.js';
import { SerialMonitorDrawer } from '../serial/serial_monitor_drawer.js';
import {
  getSimulationScene,
  publishSerialOutput,
  resetSimulationScene,
  restartSimulationProgram,
} from '../simulation/simulation_engine.js';
import { SERIAL_LINE_LIMIT } from '../store/serial_monitor_slice.js';
import { useLabStore } from '../store/use_lab_store.js';

// Tells React that `act` drives the rendering.
Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

/** The texts of the monitor's lines. */
function texts(): string[] {
  return useLabStore.getState().serialLines.map((line) => line.text);
}

beforeEach(() => {
  useLabStore.getState().clearSerial();
  useLabStore.setState({ activeDrawer: null });
});

describe('serial monitor lines', () => {
  it('splits printed text into lines and keeps an unfinished one pending', () => {
    const { appendSerialText } = useLabStore.getState();
    appendSerialText('robot', 'one\r\ntw');
    appendSerialText('robot', 'o\nthr');
    expect(texts()).toEqual(['one', 'two']);
    expect(useLabStore.getState().serialPending.robot).toBe('thr');
  });

  it('ends the unfinished line of its source before a marker', () => {
    const { appendSerialText, addSerialMarker } = useLabStore.getState();
    appendSerialText('sim', 'a');
    appendSerialText('robot', 'b');
    addSerialMarker('sim', 'started');
    const lines = useLabStore.getState().serialLines;
    expect(lines.map(({ source, kind, text }) => ({ source, kind, text }))).toEqual([
      { source: 'sim', kind: 'line', text: 'a' },
      { source: 'sim', kind: 'marker', text: 'started' },
    ]);
    expect(useLabStore.getState().serialPending).toEqual({ sim: '', robot: 'b' });
  });

  it(`keeps the newest ${SERIAL_LINE_LIMIT} lines`, () => {
    const many = Array.from({ length: SERIAL_LINE_LIMIT + 5 }, (_, i) => `${i}\n`).join('');
    useLabStore.getState().appendSerialText('sim', many);
    const lines = texts();
    expect(lines).toHaveLength(SERIAL_LINE_LIMIT);
    expect(lines[0]).toBe('5');
  });

  it('is unread until its drawer opens, and not while it is open', () => {
    const { appendSerialText, setActiveDrawer } = useLabStore.getState();
    appendSerialText('sim', 'x\n');
    expect(useLabStore.getState().serialUnread).toBe(true);
    expect(DRAWER_PANELS.serial.hasBadge?.(useLabStore.getState())).toBe(true);
    setActiveDrawer('serial');
    expect(useLabStore.getState().serialUnread).toBe(false);
    appendSerialText('sim', 'y\n');
    expect(useLabStore.getState().serialUnread).toBe(false);
  });
});

describe('serial output of the simulation', () => {
  it('reaches the monitor once per printed line', () => {
    useLabStore.getState().setRobotPlatform('calliope2017NoBlue');
    useLabStore.getState().updateWorkspaceState({
      blocks: {
        languageVersion: 0,
        blocks: [
          {
            type: 'robControls_start',
            id: 'start',
            next: {
              block: {
                type: 'robActions_serial_print',
                id: 'print',
                inputs: { OUT: { block: { type: 'text', id: 'txt', fields: { TEXT: 'hi' } } } },
              },
            },
          },
        ],
      },
    });
    resetSimulationScene();
    restartSimulationProgram();
    getSimulationScene().step(1 / 60, Date.now());
    publishSerialOutput();
    publishSerialOutput();
    expect(texts()).toEqual(['hi']);
  });

  it('caps pending and committed serial lines when output omits line breaks', () => {
    useLabStore.getState().appendSerialText('robot', 'x'.repeat(10_000));
    const state = useLabStore.getState();
    expect(state.serialPending.robot.length).toBeLessThanOrEqual(4_096);
    expect(state.serialLines.every((line) => line.text.length <= 4_096)).toBe(true);
  });
});

describe('serial monitor drawer', () => {
  it('keeps the simulation running, unlike the other drawers', () => {
    useLabStore.setState({ activeDrawer: 'sim', simRunning: true });
    useLabStore.getState().setActiveDrawer('serial');
    expect(useLabStore.getState().simRunning).toBe(true);
    useLabStore.getState().setActiveDrawer('code');
    expect(useLabStore.getState().simRunning).toBe(false);
  });
});

describe('serial monitor view', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('shows a hint while empty, then the lines with their source and markers', () => {
    act(() => root.render(<SerialMonitorDrawer />));
    expect(container.querySelector('[role="log"]')).toBeNull();
    expect(container.textContent).toContain('show on Serial Monitor');

    act(() => {
      useLabStore.getState().addSerialMarker('sim', 'Simulation started');
      useLabStore.getState().appendSerialText('sim', '42\n');
      useLabStore.getState().appendSerialText('robot', 'hello');
    });
    const rows = [...container.querySelectorAll('.edu-serial-line, .edu-serial-marker')];
    expect(rows.map((row) => row.textContent)).toEqual([
      'Simulation started',
      'Sim42',
      'Robothello',
    ]);

    const clear = container.querySelector<HTMLButtonElement>('button[aria-label="Clear"]');
    act(() => clear?.click());
    expect(container.querySelector('[role="log"]')).toBeNull();
  });
});
