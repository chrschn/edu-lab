// @vitest-environment jsdom
import { t } from '@edulab/i18n';
import type { RobotStatus } from '@edulab/protocol';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TopNavbar } from '../components/top_navbar.js';
import { runProgramOnRobot } from '../hardware/hardware_runner.js';
import { RobotConnectDialog } from '../hardware/robot_connect_dialog.js';
import { stopRobotLinkPolling } from '../hardware/robot_link.js';
import { useLabStore } from '../store/use_lab_store.js';

// Tells React that `act` drives the rendering.
Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

const TOKEN = 'ABCD2345';

let container: HTMLDivElement;
let root: Root;

/** A `fetch` that answers the lab server's robot routes; it records the URLs it was called with. */
function mockServer(status: RobotStatus): ReturnType<typeof vi.fn> {
  const fetchMock = vi.fn((input: string) => {
    const body: object = input.startsWith('/api/projectWorkflow') ? { rc: 'ok' } : status;
    return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function calledUrls(fetchMock: ReturnType<typeof vi.fn>): unknown[] {
  return fetchMock.mock.calls.map((call: unknown[]) => call[0]);
}

function codeInput(): HTMLInputElement {
  const input = container.querySelector<HTMLInputElement>('.edu-connect-code');
  if (!input) throw new Error('No code input');
  return input;
}

function typeCode(code: string): void {
  const input = codeInput();
  act(() => {
    // React tracks the value itself, so it is set through the prototype's setter.
    Reflect.set(HTMLInputElement.prototype, 'value', code, input);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

async function submit(): Promise<void> {
  const form = container.querySelector('form');
  if (!form) throw new Error('No form');
  await act(async () => {
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    // Lets the requests resolve.
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  useLabStore.getState().setRobotPlatform('ev3dev');
  useLabStore.getState().clearRobotLink();
  useLabStore.getState().dismissToast();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  stopRobotLinkPolling();
  useLabStore.getState().clearRobotLink();
  useLabStore.getState().setConnectDialogOpen(false);
  vi.unstubAllGlobals();
});

describe('running on a token-daemon robot', () => {
  it('asks for the code when no robot is linked', () => {
    runProgramOnRobot();
    expect(useLabStore.getState().connectDialogOpen).toBe(true);
  });

  it('explains a short code without asking the server', async () => {
    const fetchMock = mockServer({ state: 'connected' });
    useLabStore.getState().setConnectDialogOpen(true);
    act(() => root.render(<RobotConnectDialog />));

    typeCode('ab1o2');
    // Lowercase letters are raised, characters that codes don't use are dropped.
    expect(codeInput().value).toBe('AB2');
    await submit();
    expect(container.querySelector('.edu-connect-error')?.textContent).toBe(
      t('CONNECT_DIALOG_CODE_TOO_SHORT'),
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('links the robot with the code and sends the program', async () => {
    const fetchMock = mockServer({ state: 'connected', brickName: 'ev3dev', battery: '7.9' });
    useLabStore.getState().setConnectDialogOpen(true);
    act(() => root.render(<RobotConnectDialog />));

    typeCode(TOKEN);
    await submit();

    expect(calledUrls(fetchMock)).toEqual(['/api/robot/token', '/api/projectWorkflow']);
    const [, run] = fetchMock.mock.calls;
    const init: unknown = run?.[1];
    expect(init).toMatchObject({ method: 'POST' });
    const runBody: unknown =
      typeof init === 'object' && init !== null && 'body' in init && typeof init.body === 'string'
        ? JSON.parse(init.body)
        : null;
    expect(runBody).toMatchObject({ workflow: 'runnative', robot: 'ev3dev', token: TOKEN });

    const state = useLabStore.getState();
    expect(state.connectDialogOpen).toBe(false);
    expect(state.robotLink).toMatchObject({ state: 'busy', token: TOKEN, brickName: 'ev3dev' });
    expect(state.statusToast).toMatchObject({
      kind: 'success',
      message: t('ROBOT_LINK_CONNECTED_TOAST', { brick: 'ev3dev' }),
    });
  });

  it('shows the wrong robot type in the dialog', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          new Response(
            JSON.stringify({ rc: 'error', code: 'WRONG_ROBOT_TYPE', firmwareName: 'lejos' }),
            { status: 409 },
          ),
        ),
      ),
    );
    useLabStore.getState().setConnectDialogOpen(true);
    act(() => root.render(<RobotConnectDialog />));

    typeCode(TOKEN);
    await submit();
    expect(container.querySelector('.edu-connect-error')?.textContent).toBe(
      t('CONNECT_DIALOG_WRONG_ROBOT_TYPE', {
        firmware: 'lejos',
        robot: useLabStore.getState().manifest.displayName,
      }),
    );
    expect(useLabStore.getState().robotLink.state).toBe('none');
  });
});

describe('robot pill', () => {
  it('shows the link status only for robots with a link', () => {
    act(() => root.render(<TopNavbar />));
    expect(
      container.querySelector('.edu-robot-pill.linked .edu-robot-link-dot.none'),
    ).not.toBeNull();

    act(() => useLabStore.getState().setRobotPlatform('rcj'));
    expect(container.querySelector('button.edu-robot-pill')).not.toBeNull();
    expect(container.querySelector('.edu-robot-link-dot')).toBeNull();
  });
});
