import type { Stk500Bootloader, TransportDescriptor } from '@edulab/protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DriverEvent, SerialApi, SerialPortLike } from '../index.js';
import { Stk500SerialDriver, WebHardwareConnectionManager } from '../index.js';

const OPTIBOOT: Stk500Bootloader = {
  baudRate: 115_200,
  signature: [0x1e, 0x95, 0x0f],
  pageSize: 128,
  flashBytes: 32_256,
};
const ATMEGABOOT: Stk500Bootloader = { ...OPTIBOOT, baudRate: 57_600, flashBytes: 30_720 };

const TRANSPORT: TransportDescriptor = {
  kind: 'webserial-stk500',
  labelI18nKey: 'TRANSPORT_WEBSERIAL_STK500',
  usbFilters: [{ vendorId: 0x1a86 }],
  stk500: [OPTIBOOT],
};

/** A Nano, which may have either bootloader. */
const NANO_TRANSPORT: TransportDescriptor = { ...TRANSPORT, stk500: [OPTIBOOT, ATMEGABOOT] };

/** An ATmega328P with Optiboot, which runs its bootloader after a reset by DTR. */
class FakeBoard implements SerialPortLike, SerialApi {
  readonly flash = new Uint8Array(32_768).fill(0xff);
  readable: ReadableStream<Uint8Array> | null = null;
  writable: WritableStream<Uint8Array> | null = null;
  readonly commands: string[] = [];
  baudRate = 0;
  /** The baud rate of the bootloader that wrote the last program. */
  flashedAt = 0;
  /** The baud rate its bootloader talks at; at another one it gets only garbage. */
  bootloaderBaudRate = 115_200;
  signature = [0x1e, 0x95, 0x0f];
  /** How many syncs the bootloader misses after the reset. */
  missedSyncs = 0;
  /** Whether the bootloader answers at all. */
  silent = false;
  /** Whether it writes the pages wrongly. */
  broken = false;
  closed = true;
  programStarted = false;
  readonly disconnectListeners = new Set<(event: Event) => void>();
  private inBootloader = false;
  private address = 0;
  private pending: number[] = [];
  private controller: ReadableStreamDefaultController<Uint8Array> | null = null;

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
    this.baudRate = options.baudRate;
    this.closed = false;
    // As in browsers, each opening has new streams.
    this.readable = new ReadableStream({ start: (c) => void (this.controller = c) });
    this.writable = new WritableStream({ write: (bytes) => this.receive(bytes) });
    return Promise.resolve();
  }
  close(): Promise<void> {
    if (this.readable?.locked || this.writable?.locked) {
      return Promise.reject(new TypeError('The streams are locked.'));
    }
    this.closed = true;
    return Promise.resolve();
  }
  setSignals(signals: { dataTerminalReady?: boolean }): Promise<void> {
    // The rising DTR resets the board into its bootloader; the old program printed something.
    if (signals.dataTerminalReady) {
      this.inBootloader = !this.silent && this.baudRate === this.bootloaderBaudRate;
      this.send([0x41, 0x42]);
    }
    return Promise.resolve();
  }

  /** What the running program prints. */
  print(text: string): void {
    this.send([...new TextEncoder().encode(text)]);
  }

  private send(bytes: number[]): void {
    this.controller?.enqueue(new Uint8Array(bytes));
  }

  private receive(bytes: Uint8Array): void {
    this.pending.push(...bytes);
    // A command ends with CRC_EOP, after the page's data for PROG_PAGE.
    for (;;) {
      const command = this.pending[0];
      const length = command === 0x64 ? 5 + ((this.pending[1] << 8) | this.pending[2]) : 0;
      const end = length > 0 ? length - 1 : this.pending.indexOf(0x20);
      if (end < 0 || this.pending.length <= end) return;
      this.execute(this.pending.splice(0, end + 1));
    }
  }

  private execute(command: number[]): void {
    if (!this.inBootloader) return;
    const ok = (data: number[] = []) => this.send([0x14, ...data, 0x10]);
    switch (command[0]) {
      case 0x30:
        if (this.missedSyncs > 0) this.missedSyncs--;
        else ok();
        break;
      case 0x75:
        this.commands.push('signature');
        ok(this.signature);
        break;
      case 0x50:
        this.commands.push('enter');
        ok();
        break;
      case 0x55:
        this.address = (command[1] | (command[2] << 8)) * 2;
        ok();
        break;
      case 0x64: {
        const data = command.slice(4, -1).map((b) => (this.broken ? b ^ 1 : b));
        this.flash.set(data, this.address);
        this.commands.push(`write ${this.address}`);
        ok();
        break;
      }
      case 0x74: {
        const length = (command[1] << 8) | command[2];
        ok(Array.from(this.flash.subarray(this.address, this.address + length)));
        break;
      }
      case 0x51:
        this.commands.push('leave');
        this.flashedAt = this.baudRate;
        this.inBootloader = false;
        this.programStarted = true;
        ok();
        break;
      default:
        break;
    }
  }
}

/** The HEX file of `length` bytes counting up from 0, in records of 16 bytes. */
function hexOf(length: number): string {
  const lines: string[] = [];
  for (let address = 0; address < length; address += 16) {
    const data = Array.from(
      { length: Math.min(16, length - address) },
      (_, i) => (address + i) & 0xff,
    );
    const bytes = [data.length, address >> 8, address & 0xff, 0, ...data];
    const sum = (0x100 - (bytes.reduce((a, b) => a + b, 0) & 0xff)) & 0xff;
    lines.push(`:${[...bytes, sum].map((b) => b.toString(16).padStart(2, '0')).join('')}`);
  }
  return `${lines.join('\n')}\n:00000001FF\n`;
}

const payload = (length: number) => ({
  programName: 'NEPOprog',
  compiledBase64: btoa(hexOf(length)),
  binaryExtension: 'hex',
});

let board: FakeBoard;
let driver: Stk500SerialDriver;

beforeEach(async () => {
  vi.useFakeTimers();
  board = new FakeBoard();
  driver = new Stk500SerialDriver(() => board);
  await driver.connect(TRANSPORT);
});

afterEach(() => {
  vi.useRealTimers();
});

/** Flashes while the fake timers run. */
async function flash(length: number, onProgress?: (fraction: number) => void): Promise<void> {
  const done = driver.flashAndRun(payload(length), onProgress);
  const settled = done.catch(() => undefined);
  await vi.runAllTimersAsync();
  await settled;
  return done;
}

describe('Stk500SerialDriver', () => {
  it('writes, verifies and starts the program', async () => {
    const progress: number[] = [];
    await flash(300, (fraction) => progress.push(fraction));
    expect(board.flashedAt).toBe(115200);
    expect(board.commands).toEqual([
      'signature',
      'enter',
      'write 0',
      'write 128',
      'write 256',
      'leave',
    ]);
    expect(Array.from(board.flash.subarray(0, 300))).toEqual(
      Array.from({ length: 300 }, (_, i) => i & 0xff),
    );
    expect(board.programStarted).toBe(true);
    expect(progress.at(-1)).toBe(1);
  });

  it("reads the program's output at its baud rate after the flash", async () => {
    const events: DriverEvent[] = [];
    driver.onEvent((event) => events.push(event));
    await flash(16);
    expect({ baudRate: board.baudRate, closed: board.closed }).toEqual({
      baudRate: 9600,
      closed: false,
    });
    board.print('distance: 4');
    board.print('2\n');
    await vi.runAllTimersAsync();
    const output = events.flatMap((event) => (event.kind === 'output' ? [event.text] : []));
    expect(output.join('')).toBe('distance: 42\n');
  });

  it('closes the port when it is disconnected', async () => {
    await flash(16);
    await driver.disconnect();
    expect(board.closed).toBe(true);
  });

  it('waits for the bootloader to answer', async () => {
    board.missedSyncs = 3;
    await flash(16);
    expect(board.programStarted).toBe(true);
  });

  it('can flash again with the port it closed', async () => {
    await flash(16);
    await flash(32);
    expect(board.commands.filter((c) => c === 'leave')).toHaveLength(2);
  });

  it('refuses another board', async () => {
    board.signature = [0x1e, 0x98, 0x01];
    await expect(flash(16)).rejects.toMatchObject({ code: 'FLASH_FAILED' });
    expect(board.commands).toEqual(['signature']);
    expect(board.closed).toBe(true);
  });

  it('reports a board that does not answer', async () => {
    board.silent = true;
    await expect(flash(16)).rejects.toMatchObject({ code: 'COMMUNICATION' });
  });

  it('finds the bootloader that answers at its baud rate', async () => {
    await driver.connect(NANO_TRANSPORT);
    board.bootloaderBaudRate = 57_600;
    await flash(300);
    expect(board.flashedAt).toBe(57_600);
    expect(board.commands.at(-1)).toBe('leave');
  });

  it('takes the first bootloader that answers', async () => {
    await driver.connect(NANO_TRANSPORT);
    await flash(16);
    expect(board.flashedAt).toBe(115_200);
  });

  it('names the baud rates it tried when no bootloader answers', async () => {
    await driver.connect(NANO_TRANSPORT);
    board.silent = true;
    await expect(flash(16)).rejects.toMatchObject({
      code: 'COMMUNICATION',
      message: expect.stringContaining('115200 or 57600') as unknown,
    });
    expect(board.closed).toBe(true);
  });

  it('refuses a program too large for the bootloader that answered', async () => {
    await driver.connect(NANO_TRANSPORT);
    board.bootloaderBaudRate = 57_600;
    await expect(flash(31_000)).rejects.toMatchObject({ code: 'PROGRAM_TOO_LARGE' });
    expect(board.commands).toEqual(['signature']);
    expect(board.closed).toBe(true);
  });

  it('reports a flash that differs from the program', async () => {
    board.broken = true;
    await expect(flash(16)).rejects.toMatchObject({ code: 'FLASH_FAILED' });
    expect(board.programStarted).toBe(false);
  });

  it('refuses a program that reaches into the bootloader', async () => {
    await expect(flash(32_272)).rejects.toMatchObject({ code: 'PROGRAM_TOO_LARGE' });
    expect(board.commands).toEqual([]);
  });

  it('reports the board being unplugged', async () => {
    const events: DriverEvent[] = [];
    driver.onEvent((event) => events.push(event));
    const event = new Event('disconnect');
    Object.defineProperty(event, 'target', { value: board });
    for (const listener of board.disconnectListeners) listener(event);
    expect(events).toEqual([{ kind: 'disconnected' }]);
    expect(driver.isConnected()).toBe(false);
  });

  it('is the driver of boards with a known bootloader only', () => {
    const manager = new WebHardwareConnectionManager(() => ({
      webusb: false,
      webhid: false,
      webserial: true,
      webbluetooth: false,
      webaudio: false,
    }));
    expect(manager.pickTransport([TRANSPORT])).toBe(TRANSPORT);
    const { stk500: _, ...unknown } = TRANSPORT;
    expect(manager.pickTransport([unknown])).toBeUndefined();
  });
});
