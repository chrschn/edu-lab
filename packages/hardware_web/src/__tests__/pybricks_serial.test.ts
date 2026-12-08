import type { TransportDescriptor } from '@edulab/protocol';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  DriverEvent,
  FlashPayload,
  SerialApi,
  SerialPortInfo,
  SerialPortLike,
  SerialRequestOptions,
} from '../index.js';
import {
  FrameDecoder,
  HardwareError,
  PybricksSerialDriver,
  encodeFrame,
  encodeProgram,
  programMetaCommand,
  writeRamCommand,
} from '../index.js';

const RFCOMM_SERVICE = 'c5f50101-8280-46da-89f4-6d8051e4aeef';

const TRANSPORT: TransportDescriptor = {
  kind: 'webserial-pybricks',
  labelI18nKey: 'TRANSPORT_WEBSERIAL_PYBRICKS',
  baudRate: 115200,
  usbFilters: [{ vendorId: 0x0694, productId: 0x0005 }],
  bluetoothServiceClassIds: [RFCOMM_SERVICE],
};

/** An EV3 with Pybricks firmware behind a serial port, which records the commands it gets. */
class FakeEv3 implements SerialPortLike, SerialApi {
  readonly commands: number[][] = [];
  readonly readable: ReadableStream<Uint8Array>;
  readonly writable: WritableStream<Uint8Array>;
  /** Write size, feature flags and program size. */
  capabilities = [20, 0b10, 1000];
  /** The error status the hub answers commands with. */
  status = 0;
  /** Whether the hub answers commands at all. */
  answers = true;
  dataTerminalReady = false;
  subscribed = false;
  closed = false;
  info: SerialPortInfo = { usbVendorId: 0x0694, usbProductId: 0x0005 };
  requests: SerialRequestOptions[] = [];
  granted: SerialPortLike[] = [];
  requestError: Error | null = null;
  readonly disconnectListeners = new Set<(event: Event) => void>();
  private readonly decoder = new FrameDecoder();
  private controller: ReadableStreamDefaultController<Uint8Array> | null = null;

  constructor() {
    this.readable = new ReadableStream({ start: (c) => void (this.controller = c) });
    this.writable = new WritableStream({ write: (bytes) => this.receive(bytes) });
  }

  requestPort(options?: SerialRequestOptions): Promise<SerialPortLike> {
    if (options) this.requests.push(options);
    return this.requestError ? Promise.reject(this.requestError) : Promise.resolve(this);
  }
  getPorts(): Promise<SerialPortLike[]> {
    return Promise.resolve(this.granted);
  }
  getInfo(): SerialPortInfo {
    return this.info;
  }
  addEventListener(_type: 'disconnect', listener: (event: Event) => void): void {
    this.disconnectListeners.add(listener);
  }
  removeEventListener(_type: 'disconnect', listener: (event: Event) => void): void {
    this.disconnectListeners.delete(listener);
  }
  open(): Promise<void> {
    return Promise.resolve();
  }
  setSignals(signals: { dataTerminalReady?: boolean }): Promise<void> {
    this.dataTerminalReady = signals.dataTerminalReady ?? this.dataTerminalReady;
    return Promise.resolve();
  }
  close(): Promise<void> {
    // As in browsers, which can't close a port whose streams are locked.
    if (this.readable.locked || this.writable.locked) {
      return Promise.reject(new TypeError('The streams are locked.'));
    }
    this.closed = true;
    return Promise.resolve();
  }

  /** Sends an event, split into single bytes as a slow link might. */
  emit(event: number[]): void {
    for (const byte of encodeFrame(2, Uint8Array.from(event))) {
      this.controller?.enqueue(new Uint8Array([byte]));
    }
  }

  unplug(): void {
    this.controller?.error(new Error('The device has been lost.'));
  }

  private reply(type: number, payload: number[]): void {
    this.controller?.enqueue(encodeFrame(type, Uint8Array.from(payload)));
  }

  private receive(bytes: Uint8Array): void {
    for (const { type, payload } of this.decoder.push(bytes)) {
      const [first = 0, ...rest] = payload;
      if (type === 1) this.subscribed = first === 1;
      if (type === 2) {
        this.commands.push(rest);
        if (this.answers) this.reply(1, [first, this.status, 0, 0, 0]);
      }
      if (type === 3) this.answerRead(first, (payload[1] ?? 0) | ((payload[2] ?? 0) << 8));
    }
  }

  private answerRead(service: number, id: number): void {
    const header = [service, id & 0xff, id >> 8];
    if (service === 1 && id === 0x2a00) {
      this.reply(3, [...header, ...new TextEncoder().encode('Pangolin')]);
    } else if (service === 2 && id === 0x0003) {
      const value = new DataView(new ArrayBuffer(10));
      const [writeSize = 0, flags = 0, programSize = 0] = this.capabilities;
      value.setUint16(0, writeSize, true);
      value.setUint32(2, flags, true);
      value.setUint32(6, programSize, true);
      this.reply(3, [...header, ...new Uint8Array(value.buffer)]);
    }
  }
}

function payload(mpy: number[]): FlashPayload {
  return {
    programName: 'NEPOprog',
    compiledBase64: btoa(String.fromCharCode(...mpy)),
    binaryExtension: 'mpy',
  };
}

let ev3: FakeEv3;
let driver: PybricksSerialDriver;
let events: DriverEvent[];

beforeEach(() => {
  ev3 = new FakeEv3();
  driver = new PybricksSerialDriver(() => ev3);
  events = [];
  driver.onEvent((event) => events.push(event));
});

describe('PybricksSerialDriver', () => {
  it('offers USB and Bluetooth ports, and subscribes once it knows the hub', async () => {
    await driver.connect(TRANSPORT);
    expect(ev3.requests).toEqual([
      {
        filters: [
          { usbVendorId: 0x0694, usbProductId: 0x0005 },
          { bluetoothServiceClassId: RFCOMM_SERVICE },
        ],
        allowedBluetoothServiceClassIds: [RFCOMM_SERVICE],
      },
    ]);
    expect(ev3.dataTerminalReady).toBe(true);
    expect(ev3.subscribed).toBe(true);
    expect(driver.isConnected()).toBe(true);
    expect(driver.deviceName()).toBe('Pangolin');
  });

  it('opens the one port the user allowed before, unless asked to choose', async () => {
    ev3.granted = [ev3];
    await driver.connect(TRANSPORT);
    expect(ev3.requests).toEqual([]);
    expect(driver.isConnected()).toBe(true);

    const other = new FakeEv3();
    other.granted = [other];
    await new PybricksSerialDriver(() => other).connect(TRANSPORT, { askUser: true });
    expect(other.requests).toHaveLength(1);
  });

  it('writes the program in chunks, starts it, and starts it again unchanged', async () => {
    await driver.connect(TRANSPORT);
    const mpy = Array.from({ length: 30 }, (_, i) => i);
    await driver.flashAndRun(payload(mpy));

    const blob = [...encodeProgram(new Uint8Array(mpy))];
    expect(ev3.commands).toEqual([
      [0],
      [...programMetaCommand(0)],
      [...writeRamCommand(0, new Uint8Array(blob.slice(0, 15)))],
      [...writeRamCommand(15, new Uint8Array(blob.slice(15, 30)))],
      [...writeRamCommand(30, new Uint8Array(blob.slice(30)))],
      [...programMetaCommand(blob.length)],
      [1],
    ]);

    ev3.commands.length = 0;
    await driver.flashAndRun(payload(mpy));
    expect(ev3.commands).toEqual([[0], [1]]);
  });

  it('stops the program', async () => {
    await driver.connect(TRANSPORT);
    await driver.interrupt();
    expect(ev3.commands).toEqual([[0]]);
  });

  it('reports the program state, the battery, its output and a lost port', async () => {
    await driver.connect(TRANSPORT);
    ev3.emit([0, 0x41, 0, 0, 0, 0, 0]);
    ev3.emit([1, ...new TextEncoder().encode('Hällo')]);
    // Unplugging drops what the driver hasn't read yet.
    await vi.waitFor(() => expect(events).toHaveLength(3));
    ev3.unplug();
    await vi.waitFor(() => expect(events.at(-1)).toEqual({ kind: 'disconnected' }));
    expect(events).toEqual([
      { kind: 'battery', level: 'low' },
      { kind: 'running', running: true },
      { kind: 'output', text: 'Hällo' },
      { kind: 'disconnected' },
    ]);
    expect(driver.isConnected()).toBe(false);
    expect(ev3.closed).toBe(true);
  });

  it('reports commands the hub refuses or does not answer', async () => {
    await driver.connect(TRANSPORT);
    ev3.status = 5;
    await expect(driver.flashAndRun(payload([1, 2]))).rejects.toMatchObject({
      code: 'COMMUNICATION',
    });

    vi.useFakeTimers();
    try {
      ev3.answers = false;
      const stop = driver.interrupt();
      const result = expect(stop).rejects.toMatchObject({ code: 'STOP_FAILED' });
      await vi.advanceTimersByTimeAsync(5000);
      await result;
    } finally {
      vi.useRealTimers();
    }
  });

  it('refuses firmware without the program format, and no port', async () => {
    ev3.capabilities = [20, 0, 1000];
    await expect(driver.connect(TRANSPORT)).rejects.toMatchObject({ code: 'CAPABILITIES' });
    expect(ev3.closed).toBe(true);

    ev3.requestError = Object.assign(new Error('No port selected.'), { name: 'NotFoundError' });
    await expect(driver.connect(TRANSPORT)).rejects.toEqual(
      new HardwareError('NO_DEVICE_SELECTED'),
    );
  });
});
