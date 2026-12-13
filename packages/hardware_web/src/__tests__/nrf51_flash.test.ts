import type { TransportDescriptor } from '@edulab/protocol';
import { describe, expect, it, vi } from 'vitest';
import { DapLinkHidDriver } from '../index.js';
import type { HidApi, HidDevice, HidInputReportListener } from '../index.js';

const transport: TransportDescriptor = {
  kind: 'webhid-daplink',
  labelI18nKey: 'TRANSPORT_WEBHID_DAPLINK',
  usbFilters: [{ vendorId: 0x0d28, productId: 0x0204 }],
};

const FLASH_SIZE = 0x40000;
const UICR_BOOTLOADER = 0x10001014;

const NVMC_READY = 0x4001e400;
const NVMC_CONFIG = 0x4001e504;
const NVMC_ERASEALL = 0x4001e50c;
const POWER_RESET = 0x40000544;
const AIRCR = 0xe000ed0c;
const DHCSR = 0xe000edf0;
const DEMCR = 0xe000edfc;

/** A board with an nRF51, whose firmware has CMSIS-DAP's commands. */
class FakeNrf51Board implements HidDevice {
  readonly vendorId = 0x0d28;
  readonly productId = 0x0204;
  readonly collections = [{ usagePage: 0xff00, usage: 1 }];
  opened = false;
  /** Flash memory and UICR words by address; those that are missing are erased. */
  memory = new Map<number, number>();
  registers = new Map<number, number>([
    [0x10000010, 0x400],
    [0x10000014, 0x100],
    [DHCSR, 0],
  ]);
  idcode = 0x0bb11477;
  swd = true;
  connected = false;
  erased = 0;
  /** The program starts with a reset that ends the debug mode. */
  started = 0;
  mostInFlight = 0;
  /** Changes the word that is written to flash memory. */
  corrupt: (address: number, value: number) => number = (_address, value) => value;
  /** The block transfers that the chip answers with a fault, counted from 1. */
  faultsAt: number[] = [];
  /** The packets whose answers get lost, counted from 1. */
  losesAnswerTo: number[] = [];
  /** How often the chip is asked until it has powered up. */
  powerUpPolls = 2;
  /** The attempts to connect that fail with a fault, counted from 1. */
  connectFaultsAt: number[] = [];
  /** Whether reading the chip's description fails, as it's another chip. */
  noDescription = false;
  /** Whether the firmware has the flash commands too. */
  flashCommands = false;
  commands: number[] = [];
  opens = 0;
  private blockTransfers = 0;
  private connects = 0;
  private pollsLeft = 0;
  private faulty = false;
  private address = 0;
  private inFlight = 0;
  private busyPolls = 0;
  private linesLow = false;
  private readonly listeners = new Set<HidInputReportListener>();

  open() {
    this.opened = true;
    this.opens++;
    return Promise.resolve();
  }

  close() {
    this.opened = false;
    return Promise.resolve();
  }

  sendReport(_reportId: number, data: BufferSource) {
    const packet = new Uint8Array(data instanceof ArrayBuffer ? data : data.buffer);
    expect(packet).toHaveLength(64);
    this.mostInFlight = Math.max(this.mostInFlight, ++this.inFlight);
    this.commands.push(packet[0]);
    const answer = new Uint8Array(64);
    answer.set(this.process(packet));
    if (this.losesAnswerTo.includes(this.commands.length)) {
      this.inFlight--;
      return Promise.resolve();
    }
    setTimeout(() => {
      this.inFlight--;
      for (const listener of this.listeners) listener({ data: new DataView(answer.buffer) });
    }, 0);
    return Promise.resolve();
  }

  addEventListener(_type: 'inputreport', listener: HidInputReportListener) {
    this.listeners.add(listener);
  }

  removeEventListener(_type: 'inputreport', listener: HidInputReportListener) {
    this.listeners.delete(listener);
  }

  private process(packet: Uint8Array): number[] {
    const [command] = packet;
    const view = new DataView(packet.buffer);
    switch (command) {
      case 0x02:
        this.connected = this.swd;
        this.connects++;
        this.pollsLeft = Infinity;
        return [command, this.swd ? 1 : 0];
      case 0x03:
        this.connected = false;
        return [command, 0];
      case 0x05: {
        const answer = [command, packet[2], 1];
        let memoryAccess = false;
        let at = 3;
        for (let i = 0; i < packet[2]; i++) {
          const request = packet[at++];
          if ((request & 1) !== 0) {
            memoryAccess = true;
            if (this.pollsLeft > 0) this.faulty = true;
          }
          if ((request & 2) !== 0) {
            answer.push(...bytesOf(this.readRegister(request)));
          } else {
            this.writeRegister(request, view.getUint32(at, true));
            at += 4;
          }
        }
        // The debug port itself still answers after a fault.
        if (this.connectFaultsAt.includes(this.connects)) this.faulty = true;
        return this.faulty && memoryAccess ? [command, 0, 4] : answer;
      }
      case 0x06: {
        const count = view.getUint16(2, true);
        if (this.faultsAt.includes(++this.blockTransfers)) this.faulty = true;
        if (this.faulty) return [command, 0, 0, 4];
        if (packet[4] === 0x0f) {
          const words = Array.from({ length: count }, () => this.read());
          return [command, count, 0, 1, ...words.flatMap(bytesOf)];
        }
        for (let i = 0; i < count; i++) this.write(view.getUint32(5 + 4 * i, true));
        return [command, count, 0, 1];
      }
      case 0x10:
        expect(packet[2]).toBe(3);
        if (this.linesLow && packet[1] === 3 && this.registers.get(POWER_RESET) === 1) {
          this.started++;
        }
        this.linesLow = packet[1] === 0;
        return [command, packet[1]];
      case 0x04:
      case 0x11:
      case 0x12:
      case 0x13:
        return [command, 0];
      case 0x89:
      case 0x8a:
      case 0x8b:
      case 0x8c:
        return this.flashCommands ? [command, 0] : [0xff];
      default:
        return [0xff];
    }
  }

  private readRegister(request: number): number {
    if (request === 0x02) return this.idcode;
    if (request === 0x06) return --this.pollsLeft > 0 ? 0x50000000 : 0xf0000040;
    return this.read();
  }

  private writeRegister(request: number, value: number): void {
    if (request === 0 && (value & 0x1e) === 0x1e) this.faulty = false;
    if (request === 0x04 && value === 0x50000000) this.pollsLeft = this.powerUpPolls;
    if (request === 0x05) this.address = value;
    if (request === 0x0d) this.write(value);
  }

  /** The address increments, but not across the limits of 1 KB blocks. */
  private nextAddress(): number {
    const address = this.address;
    this.address = ((address & ~0x3ff) | ((address + 4) & 0x3ff)) >>> 0;
    return address;
  }

  private read(): number {
    const address = this.nextAddress();
    if (this.noDescription && address === 0x10000010) this.faulty = true;
    if (address === NVMC_READY) return this.busyPolls-- > 0 ? 0 : 1;
    return this.registers.get(address) ?? this.memory.get(address) ?? 0xffffffff;
  }

  private write(value: number): void {
    const address = this.nextAddress();
    const halted = this.registers.get(DHCSR) === 0x00020000;
    const isMemory = address < FLASH_SIZE || (address >= 0x10001000 && address < 0x10001100);
    if (isMemory) {
      expect(halted && this.registers.get(NVMC_CONFIG) === 1).toBe(true);
      const old = this.memory.get(address) ?? 0xffffffff;
      this.memory.set(address, (old & this.corrupt(address, value)) >>> 0);
      return;
    }
    if (address === NVMC_ERASEALL) {
      expect(halted && this.registers.get(NVMC_CONFIG) === 2).toBe(true);
      this.memory.clear();
      this.erased++;
      this.busyPolls = 3;
      return;
    }
    if (address === AIRCR && value === 0x05fa0004 && this.registers.get(DEMCR) === 1) {
      this.registers.set(DHCSR, 0x00020000);
      return;
    }
    if (address !== DHCSR) this.registers.set(address, value);
  }
}

function bytesOf(word: number): number[] {
  return [word & 0xff, (word >>> 8) & 0xff, (word >>> 16) & 0xff, word >>> 24];
}

function record(type: number, address: number, data: readonly number[]): string {
  const bytes = [data.length, address >> 8, address & 0xff, type, ...data];
  const sum = bytes.reduce((total, byte) => total + byte, 0);
  const hex = [...bytes, -sum & 0xff].map((byte) => byte.toString(16).padStart(2, '0'));
  return `:${hex.join('').toUpperCase()}\n`;
}

const END = record(1, 0, []);

/** A HEX file with the data at the address. */
function hexOf(address: number, data: readonly number[]): string {
  let hex = '';
  for (let i = 0; i < data.length; i += 16) {
    const at = address + i;
    hex += record(4, 0, [at >>> 24, (at >>> 16) & 0xff]);
    hex += record(0, at & 0xffff, data.slice(i, i + 16));
  }
  return hex;
}

const VECTORS = Array.from({ length: 0x30 }, (_, i) => i);
/** Crosses a page and has no whole number of words. */
const CODE = Array.from({ length: 2049 }, (_, i) => (7 * i) % 251);
const CODE_ADDRESS = 0x18200;
const PROGRAM =
  hexOf(0, VECTORS) +
  hexOf(CODE_ADDRESS, CODE) +
  hexOf(UICR_BOOTLOADER, [0x00, 0xc0, 0x03, 0x00]) +
  END;

async function flash(board: FakeNrf51Board, hex = PROGRAM) {
  const hid: HidApi = {
    getDevices: () => Promise.resolve([board]),
    requestDevice: () => Promise.resolve([]),
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  };
  const driver = new DapLinkHidDriver(() => hid);
  await driver.connect(transport);
  const progress: number[] = [];
  const payload = { programName: 'p', compiledBase64: btoa(hex), binaryExtension: 'hex' };
  await driver.flashAndRun(payload, (fraction) => progress.push(fraction));
  // Stops reading the program's output, which would open the board once more.
  await driver.disconnect();
  return progress;
}

/** The bytes in the board's memory. */
function bytesAt(board: FakeNrf51Board, address: number, length: number): number[] {
  return Array.from({ length }, (_, i) => {
    const at = address + i;
    return bytesOf(board.memory.get(at - (at % 4)) ?? 0xffffffff)[at % 4];
  });
}

describe('flashing an nRF51 over WebHID', () => {
  it('writes the program over SWD, restarts it and frees the board', async () => {
    const board = new FakeNrf51Board();
    board.memory.set(0x3b400, 0x12345678);
    const progress = await flash(board);

    expect(bytesAt(board, 0, VECTORS.length)).toEqual(VECTORS);
    expect(bytesAt(board, CODE_ADDRESS, CODE.length)).toEqual(CODE);
    expect(bytesAt(board, CODE_ADDRESS + CODE.length, 4)).toEqual([0xff, 0xff, 0xff, 0xff]);
    expect(board.memory.get(UICR_BOOTLOADER)).toBe(0x3c000);
    expect(board.memory.has(0x3b400)).toBe(false);
    expect(board.erased).toBe(1);
    expect(board.started).toBe(1);
    expect(board.registers.get(NVMC_CONFIG)).toBe(0);
    expect(board.registers.get(DEMCR)).toBe(0);
    expect(board.mostInFlight).toBe(2);
    expect(board.connected).toBe(false);
    expect(board.opened).toBe(false);
    expect(progress.at(-1)).toBe(1);
    expect(progress).toEqual([...progress].sort((a, b) => a - b));
  });

  it('leaves the program of the board alone if the file is damaged or does not fit', async () => {
    const damaged = PROGRAM.replace(/:10/, ':11');
    for (const [hex, code] of [
      [damaged, 'FLASH_FAILED'],
      [PROGRAM.slice(0, -END.length), 'FLASH_FAILED'],
      ['print("no HEX")', 'FLASH_FAILED'],
      [hexOf(FLASH_SIZE - 2, [1, 2, 3, 4]) + END, 'PROGRAM_TOO_LARGE'],
      [hexOf(0x10001100, [1, 2, 3, 4]) + END, 'PROGRAM_TOO_LARGE'],
    ]) {
      const board = new FakeNrf51Board();
      board.flashCommands = true;
      await expect(flash(board, hex)).rejects.toMatchObject({ code });
      expect(board.erased).toBe(0);
      expect(board.commands.filter((command) => command >= 0x80)).toEqual([]);
    }
  });

  it('leaves other chips to the flash commands', async () => {
    const cortexM4 = new FakeNrf51Board();
    cortexM4.idcode = 0x2ba01477;
    const otherM0 = new FakeNrf51Board();
    otherM0.registers.set(0x10000010, 0x200);
    const smaller = new FakeNrf51Board();
    smaller.registers.set(0x10000014, 0x80);
    for (const board of [cortexM4, otherM0, smaller]) {
      await expect(flash(board)).rejects.toMatchObject({ code: 'INTERFACE_OUTDATED' });
      expect(board.connected).toBe(false);
      board.flashCommands = true;
      await flash(board);
      expect(board.commands.slice(-3)).toEqual([0x8c, 0x8b, 0x89]);
      expect(board.erased).toBe(0);
      expect(board.connected).toBe(false);
      expect(board.opened).toBe(false);
    }
  });

  it('uses no flash commands if it can write the chip itself', async () => {
    const board = new FakeNrf51Board();
    board.flashCommands = true;
    await flash(board);
    expect(board.commands.filter((command) => command >= 0x80)).toEqual([]);
    expect(board.started).toBe(1);
  });

  it('leaves a board without SWD to the flash commands', async () => {
    const board = new FakeNrf51Board();
    board.swd = false;
    await expect(flash(board)).rejects.toMatchObject({ code: 'INTERFACE_OUTDATED' });
    board.flashCommands = true;
    await flash(board);
    expect(board.commands.slice(-3)).toEqual([0x8c, 0x8b, 0x89]);
  });

  it('waits until the chip has powered up, but not forever', async () => {
    const board = new FakeNrf51Board();
    board.powerUpPolls = 20;
    await flash(board);
    expect(board.started).toBe(1);

    board.powerUpPolls = Infinity;
    await expect(flash(board)).rejects.toMatchObject({
      code: 'FLASH_FAILED',
      message: 'SWD: no power.',
    });
    expect(board.erased).toBe(1);
    expect(board.connected).toBe(false);
  });

  it('tries connecting once more and reports why it failed', async () => {
    const board = new FakeNrf51Board();
    board.connectFaultsAt = [1];
    await flash(board);
    expect(board.started).toBe(1);

    const failing = new FakeNrf51Board();
    failing.connectFaultsAt = [1, 2];
    await expect(flash(failing)).rejects.toMatchObject({
      code: 'FLASH_FAILED',
      message: 'SWD: acknowledge 4.',
    });
    expect(failing.erased).toBe(0);
    expect(failing.connected).toBe(false);

    const other = new FakeNrf51Board();
    other.noDescription = true;
    other.flashCommands = true;
    await flash(other);
    expect(other.commands.slice(-3)).toEqual([0x8c, 0x8b, 0x89]);
    expect(other.erased).toBe(0);
  });

  it('reports wrong data in the flash memory and does not start the program', async () => {
    for (const address of [CODE_ADDRESS + 4, UICR_BOOTLOADER]) {
      const board = new FakeNrf51Board();
      board.corrupt = (at, value) => (at === address ? 0 : value);
      await expect(flash(board)).rejects.toMatchObject({
        code: 'FLASH_FAILED',
        message: expect.stringContaining('Wrong data') as string,
      });
      expect(board.started).toBe(0);
      expect(board.connected).toBe(false);
    }
  });

  it('tries a failed transfer once more', async () => {
    const board = new FakeNrf51Board();
    board.faultsAt = [30];
    const progress = await flash(board);
    expect(bytesAt(board, CODE_ADDRESS, CODE.length)).toEqual(CODE);
    expect(board.erased).toBe(2);
    expect(board.started).toBe(1);
    expect(progress).toEqual([...progress].sort((a, b) => a - b));
    expect(new Set(progress).size).toBe(progress.length);
  });

  it('reports a transfer that fails again, after which the next one works', async () => {
    const board = new FakeNrf51Board();
    board.faultsAt = Array.from({ length: 1000 }, (_, i) => 30 + i);
    await expect(flash(board)).rejects.toMatchObject({
      code: 'FLASH_FAILED',
      message: 'SWD: acknowledge 4.',
    });
    expect(board.erased).toBe(2);
    expect(board.started).toBe(0);
    expect(board.opened).toBe(false);

    board.faultsAt = [];
    await flash(board);
    expect(bytesAt(board, CODE_ADDRESS, CODE.length)).toEqual(CODE);
    expect(board.started).toBe(1);
  });

  it('uses the flash commands if writing the chip fails twice', async () => {
    const board = new FakeNrf51Board();
    board.flashCommands = true;
    board.faultsAt = Array.from({ length: 1000 }, (_, i) => 30 + i);
    await flash(board);
    expect(board.erased).toBe(2);
    expect(board.commands.slice(-2)).toEqual([0x8b, 0x89]);
    expect(board.opens).toBe(3);
    expect(board.opened).toBe(false);
  });

  it('opens the board again if an answer gets lost', async () => {
    vi.useFakeTimers();
    try {
      // While connecting, halting, writing and reading back.
      for (const packet of [1, 8, 14, 40, 60, 100, 130, 160]) {
        const board = new FakeNrf51Board();
        board.losesAnswerTo = [packet];
        const flashed = flash(board);
        await vi.advanceTimersByTimeAsync(20_000);
        await flashed;
        expect(bytesAt(board, CODE_ADDRESS, CODE.length)).toEqual(CODE);
        expect(board.started).toBe(1);
        expect(board.opens).toBe(2);
        expect(board.opened).toBe(false);
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it('notices at the end of a page that an answer in it got lost', async () => {
    const board = new FakeNrf51Board();
    board.losesAnswerTo = [60];
    const before = Date.now();
    await flash(board);
    expect(board.started).toBe(1);
    expect(board.opens).toBe(2);
    // Without waiting for an answer that won't come.
    expect(Date.now() - before).toBeLessThan(1900);

    const unlucky = new FakeNrf51Board();
    unlucky.losesAnswerTo = [60, 120];
    await expect(flash(unlucky)).rejects.toMatchObject({ code: 'COMMUNICATION' });
  });
});
