import type { TransportDescriptor } from '@edulab/protocol';
import { beforeEach, describe, expect, it } from 'vitest';
import type { DriverEvent, SerialApi, SerialPortLike } from '../index.js';
import { MicroPythonReplSerialDriver, WebHardwareConnectionManager } from '../index.js';

const TRANSPORT: TransportDescriptor = {
  kind: 'webserial-repl',
  labelI18nKey: 'TRANSPORT_WEBSERIAL_REPL',
  baudRate: 115200,
  usbFilters: [{ vendorId: 0x0694 }],
  rawRepl: true,
};

/** A MicroPython device with a raw REPL that runs one program, which prints and waits. */
class FakeDevice implements SerialPortLike, SerialApi {
  readonly sent: string[] = [];
  readonly readable: ReadableStream<Uint8Array>;
  readonly writable: WritableStream<Uint8Array>;
  baudRate = 0;
  /** Whether the program ends by itself after printing. */
  programEnds = false;
  /** Why the browser can't open the port. */
  openError: Error | null = null;
  closed = false;
  readonly disconnectListeners = new Set<(event: Event) => void>();
  private running = false;
  private source = '';
  private controller: ReadableStreamDefaultController<Uint8Array> | null = null;

  constructor() {
    this.readable = new ReadableStream({ start: (c) => void (this.controller = c) });
    this.writable = new WritableStream({ write: (bytes) => this.receive(bytes) });
  }

  requestPort(): Promise<SerialPortLike> {
    return Promise.resolve(this);
  }
  addEventListener(_type: 'disconnect', listener: (event: Event) => void): void {
    this.disconnectListeners.add(listener);
  }
  removeEventListener(_type: 'disconnect', listener: (event: Event) => void): void {
    this.disconnectListeners.delete(listener);
  }
  open(options: { baudRate: number }): Promise<void> {
    if (this.openError) return Promise.reject(this.openError);
    this.baudRate = options.baudRate;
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

  private send(text: string): void {
    this.controller?.enqueue(new TextEncoder().encode(text));
  }

  private receive(bytes: Uint8Array): void {
    const text = new TextDecoder().decode(bytes);
    if (text === '\x03\x03') {
      if (this.running) {
        this.running = false;
        this.send('\x04Traceback (most recent call last):\r\nKeyboardInterrupt:\r\n\x04>');
      }
      this.sent.push('stop');
    } else if (text === '\x01') {
      this.source = '';
      this.send('raw REPL; CTRL-B to exit\r\n>');
    } else if (text === '\x04') {
      this.sent.push(this.source);
      this.running = true;
      this.send('OKhello\r\n');
      if (this.programEnds) {
        this.running = false;
        this.send('\x04\x04>');
      }
    } else {
      this.source += text;
    }
  }
}

let device: FakeDevice;
let driver: MicroPythonReplSerialDriver;
let events: DriverEvent[];

/** Lets the device's answers arrive. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

beforeEach(async () => {
  device = new FakeDevice();
  driver = new MicroPythonReplSerialDriver(() => device);
  events = [];
  driver.onEvent((event) => events.push(event));
  await driver.connect(TRANSPORT);
});

describe('MicroPythonReplSerialDriver', () => {
  it('sends the source to the raw REPL, runs it and reports its output', async () => {
    const source = `print("hello")\n${'x = 1\n'.repeat(100)}`;
    await driver.flashAndRun({ programName: 'p', sourceCode: source, binaryExtension: 'py' });
    await settle();
    expect(device.baudRate).toBe(115200);
    // The source arrives whole, although it is sent in chunks.
    expect(device.sent).toEqual(['stop', source]);
    expect(events).toEqual([
      { kind: 'running', running: true },
      { kind: 'output', text: 'hello\r\n' },
    ]);
  });

  it('reports a port that cannot be opened', async () => {
    const blocked = new FakeDevice();
    blocked.openError = new DOMException('Failed to open serial port.', 'NetworkError');
    const blockedDriver = new MicroPythonReplSerialDriver(() => blocked);
    await expect(blockedDriver.connect(TRANSPORT)).rejects.toMatchObject({
      code: 'PORT_OPEN_FAILED',
    });
    expect(blockedDriver.isConnected()).toBe(false);
  });

  it('closes the port when it disconnects', async () => {
    expect(device.disconnectListeners.size).toBe(1);
    await driver.disconnect();
    expect(device.closed).toBe(true);
    expect(device.disconnectListeners.size).toBe(0);
    expect(events).toEqual([]);
  });

  it('reports the end of a program', async () => {
    device.programEnds = true;
    await driver.flashAndRun({ programName: 'p', sourceCode: 'pass', binaryExtension: 'py' });
    await settle();
    expect(events.at(-1)).toEqual({ kind: 'running', running: false });
  });

  it('stops the program without reporting its interruption as an error', async () => {
    await driver.flashAndRun({ programName: 'p', sourceCode: 'pass', binaryExtension: 'py' });
    await settle();
    await driver.interrupt();
    await settle();
    expect(events.at(-1)).toEqual({ kind: 'running', running: false });
    expect(events.some((e) => e.kind === 'output' && e.text.includes('Traceback'))).toBe(false);

    // The next program runs as the first did.
    await driver.flashAndRun({ programName: 'p', sourceCode: 'pass', binaryExtension: 'py' });
    await settle();
    expect(events.at(-2)).toEqual({ kind: 'running', running: true });
  });
});

describe('the WebSerial REPL transport', () => {
  it('has a driver only for devices with a raw REPL', () => {
    const manager = new WebHardwareConnectionManager(() => ({
      webusb: false,
      webhid: false,
      webserial: true,
      webbluetooth: false,
      webaudio: false,
    }));
    expect(manager.pickTransport([TRANSPORT])).toBe(TRANSPORT);
    expect(manager.pickTransport([{ ...TRANSPORT, rawRepl: undefined }])).toBeUndefined();
  });
});
