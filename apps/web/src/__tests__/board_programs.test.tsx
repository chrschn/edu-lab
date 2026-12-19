// @vitest-environment jsdom
import { DriverEvents, HardwareError, registerDriver } from '@edulab/hardware-web';
import type { ConnectOptions, FlashPayload, HardwareTransportDriver } from '@edulab/hardware-web';
import { t } from '@edulab/i18n';
import type { MessageKey } from '@edulab/i18n';
import type { CompileError, RobotId, TransportDescriptor, TransportKind } from '@edulab/protocol';
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CompilerOutputDialog } from '../hardware/compiler_output_dialog.js';
import { hardwareManager } from '../hardware/direct_link.js';
import { downloadProgram, runProgramOnRobot } from '../hardware/hardware_runner.js';
import { disconnectRobot } from '../hardware/robot_link.js';
import { RobotLinkIndicator } from '../hardware/robot_link_indicator.js';
import { TransportUnsupportedDialog } from '../hardware/transport_unsupported_dialog.js';
import { currentSharedProgram } from '../share/share_link.js';
import { useLabStore } from '../store/use_lab_store.js';

// Tells React that `act` drives the rendering.
Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

/** A USB board that records what the lab sent to it. */
class FakeBoard implements HardwareTransportDriver {
  readonly reportsProgramEnd = false;
  readonly events = new DriverEvents();
  readonly flashed: FlashPayload[] = [];
  /** Whether each connection had to ask the user for the board. */
  readonly askedUser: boolean[] = [];
  connectError: HardwareError | null = null;
  flashError: HardwareError | null = null;
  connected = false;
  onProgress: ((fraction: number) => void) | undefined;
  /** Ends the transfer; undefined before it started. */
  finish: (() => void) | undefined;

  constructor(readonly kind: TransportKind = 'webusb-daplink') {}

  connect(_descriptor: TransportDescriptor, options?: ConnectOptions): Promise<void> {
    this.askedUser.push(options?.askUser ?? false);
    if (this.connectError) return Promise.reject(this.connectError);
    this.connected = true;
    return Promise.resolve();
  }
  isConnected(): boolean {
    return this.connected;
  }
  deviceName(): undefined {
    return undefined;
  }
  flashAndRun(payload: FlashPayload, onProgress?: (fraction: number) => void): Promise<void> {
    if (this.flashError) return Promise.reject(this.flashError);
    this.flashed.push(payload);
    this.onProgress = onProgress;
    return new Promise((resolve) => {
      this.finish = resolve;
    });
  }
  disconnect(): Promise<void> {
    this.connected = false;
    // Closing the board ends a transfer.
    this.finish?.();
    return Promise.resolve();
  }
  onEvent(listener: Parameters<HardwareTransportDriver['onEvent']>[0]): () => void {
    return this.events.subscribe(listener);
  }
}

const HEX_BASE64 = btoa(':00000001FF\n');
const COMPILED = { rc: 'ok', compiledCodeBase64: HEX_BASE64, binaryExtension: 'hex' };

let board: FakeBoard;
let container: HTMLElement;
let root: Root;
/** The bodies of the requests to the lab server. */
let requests: unknown[];

/** Makes the lab server answer with the body, or fail. */
function serverAnswers(body: unknown): void {
  vi.stubGlobal('fetch', (_url: string, init: RequestInit) => {
    requests.push(typeof init.body === 'string' ? JSON.parse(init.body) : undefined);
    return body instanceof Error
      ? Promise.reject(body)
      : Promise.resolve(new Response(JSON.stringify(body)));
  });
}

/** Lets the pending promises resolve. */
function settle(): Promise<void> {
  return act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));
}

async function run(): Promise<void> {
  act(() => runProgramOnRobot());
  await settle();
}

const state = () => useLabStore.getState();
const text = (selector: string) => container.querySelector(selector)?.textContent;

beforeEach(() => {
  board = new FakeBoard();
  registerDriver('webusb-daplink', () => board);
  Object.defineProperty(navigator, 'usb', { value: {}, configurable: true });
  state().setRobotPlatform('calliope2017NoBlue');
  state().dismissToast();
  requests = [];
  serverAnswers(COMPILED);
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  act(() =>
    root.render(
      <>
        <RobotLinkIndicator />
        <TransportUnsupportedDialog />
        <CompilerOutputDialog />
      </>,
    ),
  );
});

afterEach(async () => {
  await act(() => disconnectRobot());
  await settle();
  act(() => {
    state().setTransportProblem(null);
    state().setCompilerOutput(null);
    state().setNativeCodeOverride(null);
    root.unmount();
  });
  container.remove();
  Reflect.deleteProperty(navigator, 'usb');
  Reflect.deleteProperty(navigator, 'hid');
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('running on a board with DAPLink', () => {
  it.each<RobotId>(['calliope2017NoBlue', 'calliopev3', 'microbitv2', 'joycar'])(
    'sends the HEX file that the server compiled to %s',
    async (robot) => {
      state().setRobotPlatform(robot);
      state().setNativeCodeOverride('edited');
      await run();
      expect(requests).toEqual([
        expect.objectContaining({ workflow: 'compilenative', robot, sourceCode: 'edited' }),
      ]);
      expect(board.flashed).toEqual([
        { programName: 'Program', compiledBase64: HEX_BASE64, binaryExtension: 'hex' },
      ]);
    },
  );

  describe('in a browser with WebHID', () => {
    let hidBoard: FakeBoard;

    beforeEach(() => {
      hidBoard = new FakeBoard('webhid-daplink');
      registerDriver('webhid-daplink', () => hidBoard);
      Object.defineProperty(navigator, 'hid', { value: {}, configurable: true });
    });

    it.each<[RobotId, 'hid' | 'usb']>([
      ['calliope2016', 'hid'],
      ['calliope2017', 'hid'],
      ['calliope2017NoBlue', 'hid'],
      ['calliopev3', 'usb'],
      ['microbit', 'usb'],
      ['microbitv2', 'usb'],
    ])('flashes %s over %s', async (robot, via) => {
      state().setRobotPlatform(robot);
      await run();
      expect(hidBoard.flashed).toHaveLength(via === 'hid' ? 1 : 0);
      expect(board.flashed).toHaveLength(via === 'usb' ? 1 : 0);
      hidBoard.finish?.();
    });

    it('offers the download if there is no board or its firmware is old', async () => {
      hidBoard.connectError = new HardwareError('NO_DEVICE_SELECTED');
      await run();
      expect(state().transportProblem).toBe('NO_BOARD_SELECTED');
      hidBoard.connectError = null;
      hidBoard.flashError = new HardwareError('INTERFACE_OUTDATED');
      await run();
      expect(state().transportProblem).toBe('INTERFACE_OUTDATED');
    });
  });

  it('asks for the board after the user disconnected one, and reuses it across loaded programs', async () => {
    await run();
    board.finish?.();
    await settle();
    board.askedUser.length = 0;
    const button = () => container.querySelector<HTMLButtonElement>('.edu-robot-link-disconnect');
    act(() => container.querySelector<HTMLButtonElement>('.edu-robot-link-btn')?.click());
    act(() => button()?.click());
    await settle();
    expect(state().robotLink.state).toBe('none');

    board.connectError = new HardwareError('NO_DEVICE_SELECTED');
    await run();
    board.connectError = null;
    await run();
    // A lost board or newly loaded program reuses the granted board without forcing a chooser.
    board.finish?.();
    board.connected = false;
    act(() => board.events.emit({ kind: 'disconnected' }));
    await settle();
    act(() => state().loadSharedProgram(currentSharedProgram()));
    await run();
    expect(board.askedUser).toEqual([true, true, false]);
  });

  it('shows the progress, and can send the next program when the board has this one', async () => {
    await run();
    expect(text('.edu-robot-link-percent')).toBe('0%');
    act(() => board.onProgress?.(0.42));
    expect(text('.edu-robot-link-percent')).toBe('42%');
    expect(state().robotLink.state).toBe('connected');

    board.finish?.();
    await settle();
    expect(container.querySelector('.edu-robot-link-percent')).toBeNull();
    expect(state().robotLink).toMatchObject({ state: 'connected', progress: undefined });
    expect(state().statusToast?.message).toBe(
      t('ROBOT_DIRECT_STARTED', { brick: state().manifest.displayName }),
    );

    await run();
    expect(board.flashed).toHaveLength(2);
  });

  it('shows what the compiler reports and sends nothing', async () => {
    serverAnswers({ rc: 'error', compileError: 'FAILED', compilerOut: 'program.cpp:3: error' });
    await run();
    expect(text('.edu-compiler-output-text')).toBe('program.cpp:3: error');
    expect(state().statusToast).toBeNull();
    expect(board.flashed).toEqual([]);
    expect(state().robotLink.progress).toBeUndefined();

    act(() => container.querySelector<HTMLElement>('.edu-compiler-output button')?.click());
    expect(container.querySelector('.edu-compiler-output')).toBeNull();
  });

  it.each<[CompileError, MessageKey]>([
    ['TOO_LARGE', 'HARDWARE_ERROR_PROGRAM_TOO_LARGE'],
    ['TIMEOUT', 'SERVER_COMPILE_TIMEOUT'],
    ['BUSY', 'SERVER_COMPILE_BUSY'],
    ['UNAVAILABLE', 'SERVER_COMPILE_UNAVAILABLE'],
  ])('reports the compile error %s', async (compileError, key) => {
    serverAnswers({ rc: 'error', compileError, compilerOut: 'details' });
    await run();
    expect(state().statusToast).toMatchObject({
      kind: 'error',
      message: t(key, { brick: state().manifest.displayName }),
    });
    expect(state().compilerOutput).toBeNull();
    expect(board.flashed).toEqual([]);
  });

  it.each([new Error('offline'), 'not a response'])(
    'reports a server that cannot be reached',
    async (answer) => {
      serverAnswers(answer);
      await run();
      expect(state().statusToast?.message).toBe(t('ROBOT_LINK_SERVER_UNREACHABLE'));
      expect(board.flashed).toEqual([]);
    },
  );

  it('offers the download if the user selects no board', async () => {
    board.connectError = new HardwareError('NO_DEVICE_SELECTED');
    await run();
    expect(text('.edu-transport-unsupported')).toContain(t('TRANSPORT_NO_BOARD_CALLIOPE2'));
    // Nothing is compiled before there is a board.
    expect(requests).toEqual([]);
    expect(state().robotLink.state).toBe('none');
  });

  it('names the Calliope mini 2 only for the boards that can be one', async () => {
    state().setRobotPlatform('microbitv2');
    board.connectError = new HardwareError('NO_DEVICE_SELECTED');
    await run();
    expect(text('.edu-transport-unsupported')).toContain(t('TRANSPORT_NO_BOARD_TEXT'));
    expect(text('.edu-transport-unsupported')).not.toContain(t('TRANSPORT_NO_BOARD_CALLIOPE2'));
  });

  it.each(['connectError', 'flashError'] as const)(
    'offers the download for old interface firmware (%s)',
    async (when) => {
      board[when] = new HardwareError('INTERFACE_OUTDATED');
      await run();
      expect(text('.edu-transport-unsupported')).toContain(t('TRANSPORT_OUTDATED_HINT'));
    },
  );

  it('downloads the compiled program from the dialog', async () => {
    const downloaded = vi
      .spyOn(hardwareManager, 'triggerBrowserFileDownload')
      .mockImplementation(() => undefined);
    board.connectError = new HardwareError('INTERFACE_OUTDATED');
    await run();
    act(() => container.querySelector<HTMLElement>('.edu-transport-unsupported .primary')?.click());
    await settle();
    expect(state().transportProblem).toBeNull();
    expect(downloaded).toHaveBeenCalledWith({
      programName: 'Program',
      compiledBase64: HEX_BASE64,
      binaryExtension: 'hex',
    });
  });

  it('downloads nothing that does not compile', async () => {
    const downloaded = vi
      .spyOn(hardwareManager, 'triggerBrowserFileDownload')
      .mockImplementation(() => undefined);
    serverAnswers({ rc: 'error', compileError: 'FAILED', compilerOut: 'error' });
    act(() => downloadProgram());
    await settle();
    expect(downloaded).not.toHaveBeenCalled();
    expect(text('.edu-compiler-output-text')).toBe('error');
  });

  it('reports other errors of the transfer', async () => {
    board.flashError = new HardwareError('FLASH_FAILED');
    await run();
    expect(state().statusToast).toMatchObject({
      kind: 'error',
      message: t('HARDWARE_ERROR_FLASH_FAILED', { brick: state().manifest.displayName }),
    });
    expect(state().transportProblem).toBeNull();
    expect(state().robotLink.state).toBe('connected');
  });
});

describe('AVR boards', () => {
  it('get a HEX file from the server if it compiles for the board, else the source', async () => {
    const downloaded = vi
      .spyOn(hardwareManager, 'triggerBrowserFileDownload')
      .mockImplementation(() => undefined);
    act(() => state().setRobotPlatform('mbot'));
    act(() => downloadProgram());
    await settle();
    expect(requests).toEqual([
      expect.objectContaining({ workflow: 'compilenative', robot: 'mbot' }),
    ]);
    expect(downloaded).toHaveBeenLastCalledWith(
      expect.objectContaining({ compiledBase64: HEX_BASE64, binaryExtension: 'hex' }),
    );

    act(() => state().setRobotPlatform('mega'));
    act(() => downloadProgram());
    await settle();
    expect(requests).toHaveLength(1);
    expect(downloaded).toHaveBeenLastCalledWith(
      expect.objectContaining({ sourceCode: state().generatedSourceCode }),
    );
  });
});
