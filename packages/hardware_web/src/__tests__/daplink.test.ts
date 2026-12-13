import type { TransportDescriptor } from '@edulab/protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DapLinkHidDriver, DapLinkUsbDriver } from '../index.js';
import type {
  DriverEvent,
  HidApi,
  HidCollection,
  HidConnectionListener,
  HidDevice,
  HidDeviceFilter,
  HidInputReportListener,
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

const hidTransport: TransportDescriptor = {
  ...transport,
  kind: 'webhid-daplink',
  labelI18nKey: 'TRANSPORT_WEBHID_DAPLINK',
};

/** Records that all hold the same data, and the one that ends the file. */
const HEX = `${':0400000001020304F2\n'.repeat(20)}:00000001FF\n`;
const payload = { programName: 'p', compiledBase64: btoa(HEX), binaryExtension: 'hex' };

const OPEN = 0x8a;
const CLOSE = 0x8b;
const WRITE = 0x8c;
const RESET = 0x89;
const UART_CONFIGURE = 0x82;
const UART_READ = 0x83;
/** The SWD commands that the fake boards refuse, before their flash commands are used. */
const NO_SWD = [0x02, 0x03];

const CONTROL_ONLY: UsbAlternateInterface = { interfaceClass: 0xff, endpoints: [] };
const BULK: UsbAlternateInterface = {
  interfaceClass: 0xff,
  endpoints: [
    { endpointNumber: 4, direction: 'in' },
    { endpointNumber: 5, direction: 'out' },
  ],
};

/** DAPLink's flash commands; `answer` overrides the answers to them, null for none. */
class FakeDapLink {
  readonly vendorId = 0x0d28;
  readonly productId = 0x0204;
  opened = false;
  commands: number[] = [];
  written = '';
  answer: (command: number, count: number) => number[] | null | undefined = () => undefined;
  /** Whether the firmware bridges the chip's UART, which old firmware doesn't. */
  uartBridge = true;
  /** What the program printed and nobody read yet. */
  uart: number[] = [];
  baudRate = 0;
  private stream: 'closed' | 'open' | 'ended' = 'closed';

  /** Leaves the stream open, as a transfer that was cut off does. */
  cutOff(): void {
    this.stream = 'open';
  }

  open() {
    this.opened = true;
    return Promise.resolve();
  }

  close() {
    this.opened = false;
    return Promise.resolve();
  }

  protected receive(data: BufferSource): Uint8Array | null {
    const packet = new Uint8Array(data instanceof ArrayBuffer ? data : data.buffer);
    expect(packet).toHaveLength(64);
    const [command, length] = packet;
    this.commands.push(command);
    const answer = this.answer(command, this.commands.filter((c) => c === command).length);
    if (answer === null) return null;
    // Anything but success ends a write.
    if (answer && command === WRITE && ![0, 17, 20].includes(answer[1])) this.stream = 'ended';
    return Uint8Array.from(answer ?? this.process(packet, length));
  }

  private process(packet: Uint8Array, length: number): number[] {
    const command = packet[0];
    switch (command) {
      case OPEN:
        if (this.stream !== 'closed') return [command, 5];
        this.stream = 'open';
        return [command, 0];
      case WRITE:
        if (this.stream !== 'open') return [command, 2];
        this.written += new TextDecoder().decode(packet.subarray(2, 2 + length));
        return [command, 0];
      case CLOSE:
        this.stream = 'closed';
        return [command, 0];
      case RESET:
        return [command, 1];
      case UART_CONFIGURE:
        if (!this.uartBridge) return [0xff];
        this.baudRate = new DataView(packet.buffer, packet.byteOffset + 1, 4).getUint32(0, true);
        return [command, 1];
      case UART_READ: {
        if (!this.uartBridge) return [0xff];
        const bytes = this.uart.splice(0, 62);
        return [command, bytes.length, ...bytes];
      }
      default:
        return [0xff];
    }
  }
}

class FakeBoard extends FakeDapLink implements UsbDevice {
  claimed: number | null = null;
  transfers: string[] = [];
  private reply: Uint8Array | null = new Uint8Array();

  constructor(
    readonly alternates: UsbAlternateInterface[] = [CONTROL_ONLY],
    readonly serialNumber = 'board',
  ) {
    super();
  }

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

  selectConfiguration() {
    return Promise.resolve();
  }

  claimInterface(interfaceNumber: number) {
    this.claimed = interfaceNumber;
    return Promise.resolve();
  }

  controlTransferOut(setup: UsbControlSetup, data: BufferSource) {
    this.transfers.push(`control out ${setup.request} ${setup.value} ${setup.index}`);
    this.reply = this.receive(data);
    return Promise.resolve();
  }

  controlTransferIn(setup: UsbControlSetup) {
    this.transfers.push(`control in ${setup.request} ${setup.value} ${setup.index}`);
    return this.send();
  }

  transferOut(endpoint: number, data: BufferSource) {
    this.transfers.push(`out ${endpoint}`);
    this.reply = this.receive(data);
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
}

class FakeHidBoard extends FakeDapLink implements HidDevice {
  readonly reports: number[] = [];
  /** An answer that nobody read, sent once the board is open. */
  leftOver: number[] | undefined;
  inFlight = 0;
  mostInFlight = 0;
  private readonly listeners = new Set<HidInputReportListener>();

  constructor(readonly collections: HidCollection[] = [{ usagePage: 0xff00, usage: 1 }]) {
    super();
  }

  sendReport(reportId: number, data: BufferSource) {
    this.reports.push(reportId);
    this.inFlight++;
    this.mostInFlight = Math.max(this.mostInFlight, this.inFlight);
    if (this.leftOver) this.emit(Uint8Array.from(this.leftOver));
    this.leftOver = undefined;
    const reply = this.receive(data);
    if (reply) {
      setTimeout(() => {
        this.inFlight--;
        this.emit(reply);
      }, 0);
    }
    return Promise.resolve();
  }

  addEventListener(_type: 'inputreport', listener: HidInputReportListener) {
    this.listeners.add(listener);
  }

  removeEventListener(_type: 'inputreport', listener: HidInputReportListener) {
    this.listeners.delete(listener);
  }

  private emit(report: Uint8Array): void {
    for (const listener of this.listeners) listener({ data: new DataView(report.slice().buffer) });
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
  const driver = new DapLinkUsbDriver(() => usb);
  const events: DriverEvent[] = [];
  driver.onEvent((event) => events.push(event));
  await driver.connect(transport);
  return { usb, driver, events };
}

describe('DapLinkUsbDriver', () => {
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
    await new DapLinkUsbDriver(() => granted).connect(transport);
    expect(granted.requested).toBe(0);

    for (const devices of [[], [board, new FakeBoard()]]) {
      const usb = new FakeUsb(devices, board);
      await new DapLinkUsbDriver(() => usb).connect(transport);
      expect(usb.requested).toBe(1);
    }
  });

  it('asks for the board despite a granted one if told to', async () => {
    const other = new FakeBoard();
    const usb = new FakeUsb([new FakeBoard()], other);
    const driver = new DapLinkUsbDriver(() => usb);
    await driver.connect(transport, { askUser: true });
    expect(usb.requested).toBe(1);
    await driver.flashAndRun(payload);
    expect(other.written).toBe(HEX);
  });

  it('ignores granted devices of other kinds', async () => {
    const usb = new FakeUsb(
      [Object.assign(new FakeBoard(), { productId: 0x9999 })],
      new FakeBoard(),
    );
    await new DapLinkUsbDriver(() => usb).connect(transport);
    expect(usb.requested).toBe(1);
  });

  it('reports why it could not connect', async () => {
    await expect(new DapLinkUsbDriver(() => undefined).connect(transport)).rejects.toMatchObject({
      code: 'NOT_SUPPORTED',
    });
    await expect(
      new DapLinkUsbDriver(() => new FakeUsb([])).connect(transport),
    ).rejects.toMatchObject({ code: 'NO_DEVICE_SELECTED' });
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

    it("passes on the program's output, read at its baud rate after the flash", async () => {
      const board = new FakeBoard();
      const { driver, events } = await connect(board);
      await driver.flashAndRun(payload);
      board.uart.push(...new TextEncoder().encode('hello\n'));
      await vi.advanceTimersByTimeAsync(1000);
      expect(board.baudRate).toBe(115_200);
      expect(events).toEqual([{ kind: 'output', text: 'hello\n' }]);
      expect(board.opened).toBe(true);

      // The next flash stops reading first.
      await driver.flashAndRun(payload);
      expect(board.written).toBe(HEX + HEX);
      await driver.disconnect();
      expect(board.opened).toBe(false);
    });

    it('reports once that old firmware sends no output', async () => {
      const board = new FakeBoard();
      board.uartBridge = false;
      const { driver, events } = await connect(board);
      await driver.flashAndRun(payload);
      await vi.advanceTimersByTimeAsync(1000);
      await driver.flashAndRun(payload);
      await vi.advanceTimersByTimeAsync(1000);
      expect(events).toEqual([{ kind: 'noOutput' }]);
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

class FakeHid implements HidApi {
  filters: HidDeviceFilter[] | undefined;
  private readonly listeners = {
    connect: new Set<HidConnectionListener>(),
    disconnect: new Set<HidConnectionListener>(),
  };

  constructor(
    private readonly granted: HidDevice[],
    private readonly selected: HidDevice[] = [],
  ) {}

  getDevices() {
    return Promise.resolve(this.granted);
  }

  requestDevice({ filters }: { filters: HidDeviceFilter[] }) {
    this.filters = filters;
    return Promise.resolve(this.selected);
  }

  addEventListener(type: 'connect' | 'disconnect', listener: HidConnectionListener) {
    this.listeners[type].add(listener);
  }

  removeEventListener(type: 'connect' | 'disconnect', listener: HidConnectionListener) {
    this.listeners[type].delete(listener);
  }

  emit(type: 'connect' | 'disconnect', device: HidDevice) {
    for (const listener of this.listeners[type]) listener({ device });
  }
}

async function connectHid(board: FakeHidBoard) {
  const hid = new FakeHid([board]);
  const driver = new DapLinkHidDriver(() => hid);
  const events: DriverEvent[] = [];
  driver.onEvent((event) => events.push(event));
  await driver.connect(hidTransport);
  return { hid, driver, events };
}

describe('DapLinkHidDriver', () => {
  const writes = Math.ceil(HEX.length / 62);

  it('flashes the HEX file with two packets in flight, starts it and frees the board', async () => {
    const board = new FakeHidBoard();
    const { driver } = await connectHid(board);
    const progress: number[] = [];
    await driver.flashAndRun(payload, (fraction) => progress.push(fraction));

    expect(board.written).toBe(HEX);
    expect(board.commands).toEqual([
      ...NO_SWD,
      OPEN,
      ...Array<number>(writes).fill(WRITE),
      CLOSE,
      RESET,
    ]);
    expect(new Set(board.reports)).toEqual(new Set([0]));
    expect(board.mostInFlight).toBe(2);
    expect(progress.at(-1)).toBe(1);
    expect(progress).toEqual([...progress].sort((a, b) => a - b));
    expect(board.opened).toBe(false);

    await driver.flashAndRun(payload);
    expect(board.written).toBe(HEX + HEX);
  });

  it('asks for the DAPLink interface unless exactly one board was granted before', async () => {
    const board = new FakeHidBoard();
    const other = new FakeHidBoard([{ usagePage: 1, usage: 6 }]);
    const granted = new FakeHid([other, board]);
    await new DapLinkHidDriver(() => granted).connect(hidTransport);
    expect(granted.filters).toBeUndefined();

    for (const devices of [[], [other], [board, new FakeHidBoard()]]) {
      const hid = new FakeHid(devices, [other, board]);
      const driver = new DapLinkHidDriver(() => hid);
      await driver.connect(hidTransport);
      expect(hid.filters).toEqual([
        { vendorId: 0x0d28, productId: 0x0204, usagePage: 0xff00, usage: 1 },
      ]);
      await driver.flashAndRun(payload);
    }
    expect(board.written).toBe(HEX.repeat(3));
  });

  it('asks for the board despite a granted one if told to', async () => {
    const other = new FakeHidBoard();
    const driver = new DapLinkHidDriver(() => new FakeHid([new FakeHidBoard()], [other]));
    await driver.connect(hidTransport, { askUser: true });
    await driver.flashAndRun(payload);
    expect(other.written).toBe(HEX);
  });

  it('reports why it could not connect', async () => {
    await expect(new DapLinkHidDriver(() => undefined).connect(hidTransport)).rejects.toMatchObject(
      { code: 'NOT_SUPPORTED' },
    );
    await expect(
      new DapLinkHidDriver(() => new FakeHid([])).connect(hidTransport),
    ).rejects.toMatchObject({ code: 'NO_DEVICE_SELECTED' });
  });

  it('reports firmware with neither the flash commands nor SWD when flashing', async () => {
    const board = new FakeHidBoard();
    board.answer = () => [0xff];
    const { driver } = await connectHid(board);
    await expect(driver.flashAndRun(payload)).rejects.toMatchObject({ code: 'INTERFACE_OUTDATED' });
    expect(board.commands).toEqual([...NO_SWD, OPEN]);
    expect(board.opened).toBe(false);
  });

  it('reads all answers and reports the first error if the board refuses a write', async () => {
    const board = new FakeHidBoard();
    board.answer = (command, count) =>
      command === WRITE && count === 3 ? [command, 15] : undefined;
    const { driver } = await connectHid(board);
    await expect(driver.flashAndRun(payload)).rejects.toMatchObject({
      code: 'FLASH_FAILED',
      message: `Write at ${2 * 62}: status 15.`,
    });
    // The fourth write was on its way already.
    expect(board.commands).toEqual([...NO_SWD, OPEN, WRITE, WRITE, WRITE, WRITE, CLOSE]);
    expect(board.inFlight).toBe(0);

    board.answer = () => undefined;
    board.written = '';
    await driver.flashAndRun(payload);
    expect(board.written).toBe(HEX);
  });

  it('ends with the write that completes the program', async () => {
    const board = new FakeHidBoard();
    board.answer = (command, count) =>
      command === WRITE && count === writes ? [command, 16] : undefined;
    const { driver } = await connectHid(board);
    const progress: number[] = [];
    await driver.flashAndRun(payload, (fraction) => progress.push(fraction));
    expect(board.commands).toEqual([
      ...NO_SWD,
      OPEN,
      ...Array<number>(writes).fill(WRITE),
      CLOSE,
      RESET,
    ]);
    expect(progress.at(-1)).toBe(1);
  });

  it('ends a transfer that was cut off, whose last answer nobody read', async () => {
    const board = new FakeHidBoard();
    board.cutOff();
    board.leftOver = [WRITE, 0];
    const { driver } = await connectHid(board);
    await driver.flashAndRun(payload);
    expect(board.commands.slice(0, 5)).toEqual([...NO_SWD, OPEN, CLOSE, OPEN]);
    expect(board.written).toBe(HEX);
  });

  it('reports failed transfers', async () => {
    const board = new FakeHidBoard();
    const { driver } = await connectHid(board);
    const sendReport = vi
      .spyOn(board, 'sendReport')
      .mockRejectedValue(new Error('Failed to write the report.'));
    await expect(driver.flashAndRun(payload)).rejects.toMatchObject({ code: 'COMMUNICATION' });
    sendReport.mockRestore();
    board.open = () => Promise.reject(new Error('Access denied.'));
    await expect(driver.flashAndRun(payload)).rejects.toMatchObject({ code: 'COMMUNICATION' });
  });

  it('gives up on a transfer when the user disconnects or unplugs the board', async () => {
    for (const end of ['disconnect', 'unplug'] as const) {
      const board = new FakeHidBoard();
      board.answer = (command) => (command === WRITE ? null : undefined);
      const { hid, driver } = await connectHid(board);
      const flashed = expect(driver.flashAndRun(payload)).rejects.toMatchObject({
        code: 'COMMUNICATION',
      });
      await vi.waitFor(() => expect(board.inFlight).toBe(2));
      if (end === 'disconnect') await driver.disconnect();
      else hid.emit('disconnect', board);
      await flashed;
      expect(board.opened).toBe(false);
      await driver.disconnect();
    }
  });

  describe('with time', () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it('gives up on a board that does not answer', async () => {
      const board = new FakeHidBoard();
      board.answer = (command) => (command === WRITE ? null : undefined);
      const { driver } = await connectHid(board);
      const flashed = expect(driver.flashAndRun(payload)).rejects.toMatchObject({
        code: 'COMMUNICATION',
      });
      await vi.advanceTimersByTimeAsync(11_000);
      await flashed;
      expect(board.opened).toBe(false);
    });

    it('follows a board that reconnects, but not one plugged in next to it', async () => {
      const board = new FakeHidBoard();
      const { hid, driver, events } = await connectHid(board);
      const second = new FakeHidBoard();
      hid.emit('connect', second);
      hid.emit('disconnect', second);
      hid.emit('disconnect', board);
      hid.emit('connect', new FakeHidBoard([{ usagePage: 1, usage: 6 }]));
      const again = new FakeHidBoard();
      hid.emit('connect', again);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(events).toEqual([]);
      const flashed = driver.flashAndRun(payload);
      await vi.advanceTimersByTimeAsync(1000);
      await flashed;
      expect(again.written).toBe(HEX);

      hid.emit('disconnect', again);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(events).toEqual([{ kind: 'disconnected' }]);
      expect(driver.isConnected()).toBe(false);
    });
  });
});
