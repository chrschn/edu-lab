// @vitest-environment jsdom
import { DriverEvents, HardwareError, registerDriver } from '@edulab/hardware-web';
import type { BatteryLevel, FlashPayload, HardwareTransportDriver } from '@edulab/hardware-web';
import { t } from '@edulab/i18n';
import type { TransportDescriptor, TransportKind } from '@edulab/protocol';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  robotTransport,
  runProgramOnRobot,
  stopProgramOnRobot,
} from '../hardware/hardware_runner.js';
import { errorOf, hardwareManager } from '../hardware/direct_link.js';
import { RobotLinkIndicator } from '../hardware/robot_link_indicator.js';
import type * as MpyCompiler from '../hardware/mpy_compiler.js';
import { disconnectRobot } from '../hardware/robot_link.js';
import { TransportUnsupportedDialog } from '../hardware/transport_unsupported_dialog.js';
import { useLabStore } from '../store/use_lab_store.js';

// jsdom can't load the WebAssembly compiler; mpy_compiler.test.ts tests the real one.
vi.mock('../hardware/mpy_compiler.js', async (importOriginal) => ({
  ...(await importOriginal<typeof MpyCompiler>()),
  compileMpy: (source: string) =>
    Promise.resolve(
      source.includes('syntax error')
        ? { errors: ['SyntaxError: invalid syntax'] }
        : { mpy: new Uint8Array([0x4d, 6]), errors: [] },
    ),
}));

// Tells React that `act` drives the rendering.
Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

/** A robot that records what the lab asked it to do. */
class FakeDriver implements HardwareTransportDriver {
  readonly reportsProgramEnd = true;
  readonly events = new DriverEvents();
  readonly flashed: FlashPayload[] = [];
  connectError: HardwareError | null = null;
  connected = false;
  battery: BatteryLevel | undefined;
  interrupts = 0;

  constructor(readonly kind: TransportKind = 'webble-pybricks') {}

  connect(_descriptor: TransportDescriptor): Promise<void> {
    if (this.connectError) return Promise.reject(this.connectError);
    this.connected = true;
    return Promise.resolve();
  }
  isConnected(): boolean {
    return this.connected;
  }
  deviceName(): string {
    return 'Pybricks Hub';
  }
  batteryLevel(): BatteryLevel | undefined {
    return this.battery;
  }
  flashAndRun(payload: FlashPayload): Promise<void> {
    this.flashed.push(payload);
    return Promise.resolve();
  }
  interrupt(): Promise<void> {
    this.interrupts++;
    return Promise.resolve();
  }
  disconnect(): Promise<void> {
    this.connected = false;
    return Promise.resolve();
  }
  onEvent(listener: Parameters<HardwareTransportDriver['onEvent']>[0]): () => void {
    return this.events.subscribe(listener);
  }
}

let fake: FakeDriver;

/** Lets the driver's promises resolve. */
function settle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

beforeEach(() => {
  fake = new FakeDriver();
  registerDriver('webble-pybricks', () => fake);
  Object.defineProperty(navigator, 'bluetooth', { value: {}, configurable: true });
  useLabStore.getState().setRobotPlatform('spikePybricks');
  useLabStore.getState().clearRobotLink();
  useLabStore.getState().dismissToast();
});

afterEach(async () => {
  await disconnectRobot();
  Reflect.deleteProperty(navigator, 'bluetooth');
  vi.restoreAllMocks();
});

describe('running on a robot the browser connects to', () => {
  it('uses the Bluetooth driver when the browser has Web Bluetooth', () => {
    expect(robotTransport(useLabStore.getState().manifest)?.kind).toBe('webble-pybricks');
    Reflect.deleteProperty(navigator, 'bluetooth');
    expect(robotTransport(useLabStore.getState().manifest)).toBeUndefined();
  });

  it('lists the drivers the browser lacks and offers the download instead', async () => {
    Reflect.deleteProperty(navigator, 'bluetooth');
    const downloaded = vi
      .spyOn(hardwareManager, 'triggerBrowserFileDownload')
      .mockImplementation(() => undefined);
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    act(() => root.render(<TransportUnsupportedDialog />));

    act(() => runProgramOnRobot());
    expect(useLabStore.getState().statusToast).toBeNull();
    const item = t('TRANSPORT_UNSUPPORTED_ITEM', {
      transport: t('TRANSPORT_WEBBLE_PYBRICKS'),
      api: 'Web Bluetooth',
    });
    expect(container.querySelector('.edu-transport-unsupported-list')?.textContent).toBe(item);

    const download = [...container.querySelectorAll('button')].find(
      (button) => button.textContent === t('TRANSPORT_UNSUPPORTED_DOWNLOAD'),
    );
    act(() => download?.click());
    expect(useLabStore.getState().transportProblem).toBeNull();
    expect(container.querySelector('.edu-transport-unsupported')).toBeNull();
    await settle();
    // The download is the compiled program.
    expect(downloaded).toHaveBeenCalledWith({
      programName: 'Program',
      compiledBase64: 'TQY=',
      binaryExtension: 'mpy',
    });
    expect(useLabStore.getState().statusToast?.message).toContain('Program.mpy');

    act(() => root.unmount());
    container.remove();
  });

  it.each([
    ['X11; Linux x86_64', true],
    ['Windows NT 10.0; Win64; x64', false],
    ['Linux; Android 15', false],
  ])('explains a port that cannot be opened (%s)', async (system, showsLink) => {
    const serialFake = new FakeDriver('webserial-repl');
    serialFake.connectError = new HardwareError('PORT_OPEN_FAILED');
    registerDriver('webserial-repl', () => serialFake);
    Object.defineProperty(navigator, 'serial', { value: {}, configurable: true });
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(`Mozilla/5.0 (${system})`);
    useLabStore.getState().setRobotPlatform('spike');
    const container = document.createElement('div');
    const root = createRoot(container);
    act(() => root.render(<TransportUnsupportedDialog />));

    runProgramOnRobot();
    await act(settle);
    expect(container.textContent).toContain(t('TRANSPORT_PORT_IN_USE_HINT'));
    expect(container.querySelector('a')?.href).toBe(
      showsLink ? 'https://github.com/pybricks/pbrick-rules#readme' : undefined,
    );
    // The download wouldn't help.
    const buttons = container.querySelectorAll('button');
    expect(buttons).toHaveLength(1);
    expect(buttons[0]?.classList.contains('primary')).toBe(true);

    act(() => useLabStore.getState().setTransportProblem(null));
    act(() => root.unmount());
    Reflect.deleteProperty(navigator, 'serial');
  });

  it('connects on the first run, sends the program and reports that it runs', async () => {
    runProgramOnRobot();
    await settle();
    expect(fake.flashed).toHaveLength(1);
    expect(fake.flashed[0]).toMatchObject({ compiledBase64: 'TQY=', binaryExtension: 'mpy' });
    expect(useLabStore.getState().robotLink).toMatchObject({
      state: 'busy',
      via: 'direct',
      brickName: 'Pybricks Hub',
    });
    expect(useLabStore.getState().statusToast?.message).toBe(
      t('ROBOT_DIRECT_STARTED', { brick: 'Pybricks Hub' }),
    );

    // The second run reuses the connection.
    runProgramOnRobot();
    await settle();
    expect(fake.flashed).toHaveLength(2);
  });

  it('passes what the program prints on to the serial monitor, after a marker', async () => {
    useLabStore.getState().clearSerial();
    runProgramOnRobot();
    await settle();
    fake.events.emit({ kind: 'output', text: '1\n2' });
    fake.events.emit({ kind: 'output', text: '\n' });
    const lines = useLabStore.getState().serialLines;
    expect(lines.map(({ source, kind }) => `${source} ${kind}`)).toEqual([
      'robot marker',
      'robot line',
      'robot line',
    ]);
    expect(lines[0]?.text).toContain('Pybricks Hub');
    expect(lines.slice(1).map((line) => line.text)).toEqual(['1', '2']);
  });

  it('stops the program, and shows the traceback line when the program fails', async () => {
    runProgramOnRobot();
    await settle();
    stopProgramOnRobot();
    await settle();
    expect(fake.interrupts).toBe(1);

    fake.events.emit({ kind: 'output', text: 'Traceback (most recent call last):\n' });
    fake.events.emit({ kind: 'output', text: "NameError: name 'x' isn't defined\n" });
    fake.events.emit({ kind: 'running', running: false });
    expect(useLabStore.getState().robotLink.state).toBe('connected');
    expect(useLabStore.getState().statusToast).toMatchObject({
      kind: 'error',
      message: t('ROBOT_DIRECT_PROGRAM_FAILED', {
        brick: 'Pybricks Hub',
        error: "NameError: name 'x' isn't defined",
      }),
    });
  });

  it('names the error that ended a program, without the hints after it', () => {
    expect(
      errorOf('Traceback (most recent call last):\n  File "x.py", line 2\nNameError: name \'x\'\n'),
    ).toBe("NameError: name 'x'");
    expect(
      errorOf(
        [
          'Traceback (most recent call last):',
          '  File "__main__.py", line 9, in <module>',
          'OSError: [Errno 19] ENODEV: ',
          '',
          'A sensor or motor is not connected to the specified port:',
          '--> Check the cables to each motor and sensor.',
          "    the line number given in the 'Traceback' above.",
          '',
        ].join('\r\n'),
      ),
    ).toBe('OSError: [Errno 19] ENODEV: A sensor or motor is not connected to the specified port');
  });

  it('shows the battery level reported while connecting and later', async () => {
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    act(() => root.render(<RobotLinkIndicator />));
    fake.battery = 'ok';
    await act(async () => {
      runProgramOnRobot();
      await settle();
    });
    act(() => container.querySelector<HTMLButtonElement>('.edu-robot-link-btn')?.click());
    const gauge = () => container.querySelector('.edu-battery-gauge')?.getAttribute('aria-label');
    expect(gauge()).toBe(t('ROBOT_LINK_BATTERY_OK'));

    act(() => fake.events.emit({ kind: 'battery', level: 'low' }));
    act(() => fake.events.emit({ kind: 'running', running: false }));
    expect(gauge()).toBe(t('ROBOT_LINK_BATTERY_LOW'));

    act(() => root.unmount());
    container.remove();
  });

  it('shows the battery voltage with a gauge for the battery of the platform', async () => {
    const serialFake = new FakeDriver('webserial-repl');
    registerDriver('webserial-repl', () => serialFake);
    Object.defineProperty(navigator, 'serial', { value: {}, configurable: true });
    useLabStore.getState().setRobotPlatform('spike');
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    act(() => root.render(<RobotLinkIndicator />));
    await act(async () => {
      runProgramOnRobot();
      await settle();
    });
    act(() => container.querySelector<HTMLButtonElement>('.edu-robot-link-btn')?.click());
    act(() => serialFake.events.emit({ kind: 'batteryVoltage', volts: 7.381, type: 'li-ion' }));
    act(() => serialFake.events.emit({ kind: 'running', running: false }));
    expect(container.querySelector('.edu-battery-gauge')?.getAttribute('aria-label')).toBe(
      t('ROBOT_LINK_BATTERY_CHARGE', { percent: 63, volts: '7.4' }),
    );

    act(() => root.unmount());
    container.remove();
    Reflect.deleteProperty(navigator, 'serial');
  });

  it('sends nothing and shows the compiler error if the program does not compile', async () => {
    useLabStore.getState().setNativeCodeOverride('syntax error');
    runProgramOnRobot();
    await settle();
    expect(fake.flashed).toHaveLength(0);
    expect(useLabStore.getState().statusToast).toMatchObject({
      kind: 'error',
      message: t('MPY_COMPILE_FAILED', { error: 'SyntaxError: invalid syntax' }),
    });
    useLabStore.getState().setNativeCodeOverride(null);
  });

  it('reports a lost robot and connects anew on the next run', async () => {
    runProgramOnRobot();
    await settle();
    fake.connected = false;
    fake.events.emit({ kind: 'disconnected' });
    expect(useLabStore.getState().robotLink.state).toBe('disconnected');

    runProgramOnRobot();
    await settle();
    expect(fake.flashed).toHaveLength(2);
    expect(useLabStore.getState().robotLink.state).toBe('busy');
  });

  it('ends the link quietly if the user selects no robot, and shows other errors', async () => {
    fake.connectError = new HardwareError('NO_DEVICE_SELECTED');
    runProgramOnRobot();
    await settle();
    expect(useLabStore.getState().robotLink.state).toBe('none');
    expect(useLabStore.getState().statusToast).toBeNull();

    fake.connectError = new HardwareError('CAPABILITIES');
    runProgramOnRobot();
    await settle();
    expect(useLabStore.getState().statusToast).toMatchObject({
      kind: 'error',
      message: t('HARDWARE_ERROR_CAPABILITIES', {
        brick: useLabStore.getState().manifest.displayName,
      }),
    });
  });
});
