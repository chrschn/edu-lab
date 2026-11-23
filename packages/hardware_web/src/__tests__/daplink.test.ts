import type { TransportDescriptor } from '@edulab/protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DapLinkDriver } from '../index.js';
import type {
  DriverEvent,
  UsbAlternateInterface,
  UsbApi,
  UsbConnectionListener,
  UsbControlSetup,
  UsbDevice,
} from '../index.js';

const transport: TransportDescriptor = {
  kind: 'webusb-daplink',
  labelI18nKey: 'TRANSPORT_WEBUSB_DAPLINK',
  usbFilters: [{ vendorId: 0x0d28, productId: 0x0204 }],
};

const HEX = Array.from({ length: 20 }, (_, i) => `:line ${i} of the program\n`).join('');
const payload = { programName: 'p', compiledBase64: btoa(HEX), binaryExtension: 'hex' };

const OPEN = 0x8a;
const CLOSE = 0x8b;
const WRITE = 0x8c;
const RESET = 0x89;

const CONTROL_ONLY: UsbAlternateInterface = { interfaceClass: 0xff, endpoints: [] };
const BULK: UsbAlternateInterface = {
  interfaceClass: 0xff,
  endpoints: [
    { endpointNumber: 4, direction: 'in' },
    { endpointNumber: 5, direction: 'out' },
  ],
};

/** A board with DAPLink; `answer` overrides the answers to commands. */
class FakeBoard implements UsbDevice {
  readonly vendorId = 0x0d28;
  readonly productId = 0x0204;
  opened = false;
  claimed: number | null = null;
  commands: number[] = [];
  written = '';
  transfers: string[] = [];
  answer: (command: number, count: number) => number[] | null | undefined = () => undefined;
  private streamOpen = false;
  private reply: Uint8Array | null = new Uint8Array();

  constructor(
    readonly alternates: UsbAlternateInterface[] = [CONTROL_ONLY],
    readonly serialNumber = 'board',
  ) {}

  get configurations() {
    return [
      {
        configurationValue: 1,
        interfaces: [
          { interfaceNumber: 0, alternates: [{ interfaceClass: 8, endpoints: [] }] },
          ...this.alternates.map((alternate, i) => ({
            interfaceNumber: 4 + i,
            alternates: [alternate],
          })),
        ],
      },
    ];
  }

  /** Leaves the stream open, as a transfer that was cut off does. */
  cutOff(): void {
    this.streamOpen = true;
  }

  open() {
    this.opened = true;
    return Promise.resolve();
  }

  close() {
    this.opened = false;
    return Promise.resolve();
  }

  selectConfiguration() {
    return Promise.resolve();
  }

  claimInterface(interfaceNumber: number) {
    this.claimed = interfaceNumber;
    return Promise.resolve();
  }

  controlTransferOut(setup: UsbControlSetup, data: BufferSource) {
    this.transfers.push(`control out ${setup.request} ${setup.value} ${setup.index}`);
    this.receive(data);
    return Promise.resolve();
  }

  controlTransferIn(setup: UsbControlSetup) {
    this.transfers.push(`control in ${setup.request} ${setup.value} ${setup.index}`);
    return this.send();
  }

  transferOut(endpoint: number, data: BufferSource) {
    this.transfers.push(`out ${endpoint}`);
    this.receive(data);
    return Promise.resolve();
  }

  transferIn(endpoint: number) {
    this.transfers.push(`in ${endpoint}`);
    return this.send();
  }

  private send(): Promise<{ data: DataView }> {
    const { reply } = this;
    if (!reply) return new Promise(() => undefined);
    return Promise.resolve({ data: new DataView(reply.slice().buffer) });
  }

  private receive(data: BufferSource): void {
    const packet = new Uint8Array(data instanceof ArrayBuffer ? data : data.buffer);
    expect(packet).toHaveLength(64);
    const [command, length] = packet;
    this.commands.push(command);
    const answer = this.answer(command, this.commands.filter((c) => c === command).length);
    this.reply = answer === null ? null : Uint8Array.from(answer ?? this.process(packet, length));
  }

  private process(packet: Uint8Array, length: number): number[] {
    const command = packet[0];
    switch (command) {
      case OPEN:
        if (this.streamOpen) return [command, 5];
        this.streamOpen = true;
        return [command, 0];
      case WRITE:
        this.written += new TextDecoder().decode(packet.subarray(2, 2 + length));
        return [command, 0];
      case CLOSE:
        this.streamOpen = false;
        return [command, 0];
      case RESET:
        return [command, 1];
      default:
        return [0xff];
    }
  }
}

class FakeUsb implements UsbApi {
  requested = 0;
  private readonly listeners = {
    connect: new Set<UsbConnectionListener>(),
    disconnect: new Set<UsbConnectionListener>(),
  };

  constructor(
    private readonly granted: UsbDevice[],
    private readonly selected?: UsbDevice,
  ) {}

  getDevices() {
    return Promise.resolve(this.granted);
  }

  requestDevice() {
    this.requested++;
    if (this.selected) return Promise.resolve(this.selected);
    const error = new Error('No device selected.');
    error.name = 'NotFoundError';
    return Promise.reject(error);
  }

  addEventListener(type: 'connect' | 'disconnect', listener: UsbConnectionListener) {
    this.listeners[type].add(listener);
  }

  removeEventListener(type: 'connect' | 'disconnect', listener: UsbConnectionListener) {
    this.listeners[type].delete(listener);
  }

  emit(type: 'connect' | 'disconnect', device: UsbDevice) {
    for (const listener of this.listeners[type]) listener({ device });
  }
}

async function connect(board: FakeBoard) {
  const usb = new FakeUsb([board]);
  const driver = new DapLinkDriver(() => usb);
  const events: DriverEvent[] = [];
  driver.onEvent((event) => events.push(event));
  await driver.connect(transport);
  return { usb, driver, events };
}

describe('DapLinkDriver', () => {
  it('flashes the HEX file, starts it and frees the board', async () => {
    const board = new FakeBoard();
    const { driver } = await connect(board);
    const progress: number[] = [];
    await driver.flashAndRun(payload, (fraction) => progress.push(fraction));

    expect(board.written).toBe(HEX);
    const writes = Math.ceil(HEX.length / 62);
    expect(board.commands).toEqual([OPEN, ...Array<number>(writes).fill(WRITE), CLOSE, RESET]);
    expect(progress.at(-1)).toBe(1);
    expect(progress).toEqual([...progress].sort((a, b) => a - b));
    expect(board.claimed).toBe(4);
    expect(board.transfers.slice(0, 2)).toEqual(['control out 9 512 4', 'control in 1 256 4']);
    expect(board.opened).toBe(false);
    expect(driver.isConnected()).toBe(true);
  });

  it('prefers an interface with endpoints', async () => {
    const board = new FakeBoard([CONTROL_ONLY, BULK]);
    const { driver } = await connect(board);
    await driver.flashAndRun(payload);
    expect(board.claimed).toBe(5);
    expect(new Set(board.transfers)).toEqual(new Set(['out 5', 'in 4']));
    expect(board.written).toBe(HEX);
  });

  it('asks for the board unless exactly one was granted before', async () => {
    const board = new FakeBoard();
    const granted = new FakeUsb([board]);
    await new DapLinkDriver(() => granted).connect(transport);
    expect(granted.requested).toBe(0);

    for (const devices of [[], [board, new FakeBoard()]]) {
      const usb = new FakeUsb(devices, board);
      await new DapLinkDriver(() => usb).connect(transport);
      expect(usb.requested).toBe(1);
    }
  });

  it('ignores granted devices of other kinds', async () => {
    const usb = new FakeUsb(
      [Object.assign(new FakeBoard(), { productId: 0x9999 })],
      new FakeBoard(),
    );
    await new DapLinkDriver(() => usb).connect(transport);
    expect(usb.requested).toBe(1);
  });

  it('reports why it could not connect', async () => {
    await expect(new DapLinkDriver(() => undefined).connect(transport)).rejects.toMatchObject({
      code: 'NOT_SUPPORTED',
    });
    await expect(new DapLinkDriver(() => new FakeUsb([])).connect(transport)).rejects.toMatchObject(
      { code: 'NO_DEVICE_SELECTED' },
    );
    // Old firmware only has the drive, the serial port and HID.
    const old = new FakeBoard([{ interfaceClass: 3, endpoints: [] }]);
    await expect(connect(old)).rejects.toMatchObject({ code: 'INTERFACE_OUTDATED' });
  });

  it('reports firmware without the flash commands', async () => {
    const board = new FakeBoard();
    board.answer = () => [0xff];
    const { driver } = await connect(board);
    await expect(driver.flashAndRun(payload)).rejects.toMatchObject({ code: 'INTERFACE_OUTDATED' });
    expect(board.opened).toBe(false);
  });

  it('ends a transfer that was cut off', async () => {
    const board = new FakeBoard();
    board.cutOff();
    const { driver } = await connect(board);
    await driver.flashAndRun(payload);
    expect(board.commands.slice(0, 3)).toEqual([OPEN, CLOSE, OPEN]);
    expect(board.written).toBe(HEX);
  });

  it('reports a program that the board refuses', async () => {
    for (const refused of [OPEN, WRITE, CLOSE]) {
      const board = new FakeBoard();
      board.answer = (command) => (command === refused ? [command, 3] : undefined);
      const { driver } = await connect(board);
      await expect(driver.flashAndRun(payload)).rejects.toMatchObject({ code: 'FLASH_FAILED' });
      // The stream is closed for the next attempt.
      expect(board.commands).toContain(CLOSE);
      expect(board.commands).not.toContain(RESET);
    }
  });

  it('stops writing when the board has the whole program, and goes on when it may not', async () => {
    for (const [status, writes] of [
      [16, 2],
      [19, 2],
      [17, 7],
      [20, 7],
    ]) {
      const board = new FakeBoard();
      board.answer = (command, count) =>
        command === WRITE && count === 2 ? [command, status] : undefined;
      const { driver } = await connect(board);
      await driver.flashAndRun({ ...payload, compiledBase64: btoa('x'.repeat(62 * 7)) });
      expect(board.commands.filter((c) => c === WRITE)).toHaveLength(writes);
      expect(board.commands.at(-1)).toBe(RESET);
    }
  });

  it('sends one program at a time and none without a board', async () => {
    const { driver } = await connect(new FakeBoard());
    const first = driver.flashAndRun(payload);
    await expect(driver.flashAndRun(payload)).rejects.toMatchObject({ code: 'BUSY' });
    await first;
    await driver.disconnect();
    expect(driver.isConnected()).toBe(false);
    await expect(driver.flashAndRun(payload)).rejects.toMatchObject({ code: 'NOT_CONNECTED' });
  });

  it('reports other answers and failed transfers', async () => {
    const board = new FakeBoard();
    board.answer = () => [0x00, 0];
    const { driver } = await connect(board);
    await expect(driver.flashAndRun(payload)).rejects.toMatchObject({ code: 'COMMUNICATION' });
    board.open = () => Promise.reject(new Error('Access denied.'));
    await expect(driver.flashAndRun(payload)).rejects.toMatchObject({ code: 'COMMUNICATION' });
  });

  describe('with time', () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it('gives up on a board that does not answer', async () => {
      const board = new FakeBoard();
      board.answer = () => null;
      const { driver } = await connect(board);
      const flashed = expect(driver.flashAndRun(payload)).rejects.toMatchObject({
        code: 'COMMUNICATION',
      });
      await vi.advanceTimersByTimeAsync(10_000);
      await flashed;
      expect(board.opened).toBe(false);
    });

    it('reports an unplugged board, but not one that reconnects', async () => {
      const board = new FakeBoard();
      const { usb, driver, events } = await connect(board);
      usb.emit('disconnect', new FakeBoard([], 'other'));
      usb.emit('disconnect', board);
      const again = new FakeBoard();
      await vi.advanceTimersByTimeAsync(1000);
      usb.emit('connect', again);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(events).toEqual([]);
      await driver.flashAndRun(payload);
      expect(again.written).toBe(HEX);

      usb.emit('disconnect', again);
      usb.emit('connect', new FakeBoard([], 'other'));
      await vi.advanceTimersByTimeAsync(60_000);
      expect(events).toEqual([{ kind: 'disconnected' }]);
      expect(driver.isConnected()).toBe(false);
    });
  });
});
