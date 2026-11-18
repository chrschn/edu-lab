// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ComponentEditor } from '../configuration/component_editor.js';
import { useLabStore } from '../store/use_lab_store.js';

// Tells React that `act` drives the rendering.
Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

let container: HTMLDivElement;
let root: Root;

function render(): void {
  act(() => root.render(<ComponentEditor />));
}

function addBar(): HTMLElement {
  const bar = container.querySelector<HTMLElement>('.edu-config-add-bar');
  if (!bar) throw new Error('No add bar');
  return bar;
}

function selects(scope: ParentNode): HTMLSelectElement[] {
  return [...scope.querySelectorAll('select')];
}

function choose(select: HTMLSelectElement | undefined, value: string): void {
  if (!select) throw new Error('No select');
  act(() => {
    select.value = value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

function optionTexts(select: HTMLSelectElement | undefined): Array<[string, boolean]> {
  return [...(select?.options ?? [])].map((o) => [o.text, o.disabled]);
}

function clickAdd(): void {
  const button = addBar().querySelector('button');
  act(() => button?.click());
}

function rowOf(name: string): HTMLTableRowElement {
  const row = [...container.querySelectorAll('tbody tr')].find(
    (r) => r.querySelector('strong')?.textContent === name,
  );
  if (!(row instanceof HTMLTableRowElement)) throw new Error(`No row ${name}`);
  return row;
}

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('component editor', () => {
  it('edits the declared settings of a motor', () => {
    useLabStore.getState().setRobotPlatform('ev3dev');
    render();
    const [port, type, regulation, reverse, side] = selects(rowOf('B'));
    expect(port?.value).toBe('B');
    expect(optionTexts(type)).toEqual([
      ['large motor', false],
      ['medium motor', false],
      ['other power consumer', false],
    ]);
    expect([type?.value, regulation?.value, reverse?.value, side?.value]).toEqual([
      'LARGE',
      'TRUE',
      'OFF',
      'RIGHT',
    ]);

    choose(type, 'MEDIUM');
    choose(reverse, 'ON');
    expect(useLabStore.getState().configuration.components.B?.properties).toMatchObject({
      MOTOR_TYPE: 'MEDIUM',
      MOTOR_REVERSE: 'ON',
    });
  });

  it('offers only free connectors that fit and stores one connection', () => {
    useLabStore.getState().setRobotPlatform('ev3dev');
    render();
    const [type, port] = selects(addBar());
    expect(type?.value).toBe('MOTOR');
    expect(port?.value).toBe('A');
    expect(optionTexts(port)).toEqual([
      ['Motor A', false],
      ['Motor B (used by B)', false],
      ['Motor C (used by C)', false],
      ['Motor D', false],
    ]);

    clickAdd();
    expect(useLabStore.getState().configuration.components.A?.connections).toEqual({ PORT: 'A' });

    // All sensor ports are taken by the preset.
    choose(selects(addBar())[0], 'TOUCH');
    expect(addBar().textContent).toContain('No free connector left');
    expect(addBar().querySelector('button')?.disabled).toBe(true);
  });

  it('shows errors on the row and keeps a wrong connector selectable', () => {
    const store = useLabStore.getState();
    store.setRobotPlatform('ev3dev');
    const { configuration } = useLabStore.getState();
    const motor = configuration.components.B;
    if (!motor) throw new Error('EV3 preset has motor B');
    store.updateConfiguration({
      ...configuration,
      components: { ...configuration.components, B: { ...motor, connections: { PORT: '1' } } },
    });
    render();
    const row = rowOf('B');
    expect(row.className).toContain('edu-config-row-error');
    expect(row.textContent).toContain('cannot be connected to Sensor 1');

    choose(selects(row)[0], 'D');
    expect(useLabStore.getState().configuration.components.B?.connections).toEqual({ PORT: 'D' });
    expect(rowOf('B').className).not.toContain('edu-config-row-error');
  });

  it('lets two components swap their ports', () => {
    useLabStore.getState().setRobotPlatform('ev3dev');
    render();
    choose(selects(rowOf('1'))[0], '2');
    expect(rowOf('1').className).toContain('edu-config-row-error');
    expect(rowOf('2').textContent).toContain('used by several components');

    choose(selects(rowOf('2'))[0], '1');
    const { components } = useLabStore.getState().configuration;
    expect(components['1']?.connections).toEqual({ PORT: '2' });
    expect(components['2']?.connections).toEqual({ PORT: '1' });
    expect(container.querySelector('.edu-config-row-error')).toBeNull();
  });

  it('lets a drive choose only the ports of configured motors', () => {
    useLabStore.getState().setRobotPlatform('spike');
    render();
    const [left, right] = selects(rowOf('_D'));
    expect(optionTexts(left)).toEqual([
      ['Port A', false],
      ['Port B', false],
    ]);
    expect(right?.value).toBe('B');
    // The preset already has its one drive.
    const drive = [...(selects(addBar())[0]?.options ?? [])].find(
      (o) => o.value === 'DIFFERENTIALDRIVE',
    );
    expect(drive?.disabled).toBe(true);
  });
});
