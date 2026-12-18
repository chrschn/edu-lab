/** Accesses a chip's memory over SWD with CMSIS-DAP's commands, which all DAPLink versions have. */
import { DAPLINK_PACKET_SIZE, sendCommand } from './daplink_protocol.js';
import type { PacketChannel } from './daplink_protocol.js';
import { HardwareError } from './transport.js';

const COMMAND_CONNECT = 0x02;
const COMMAND_DISCONNECT = 0x03;
const COMMAND_TRANSFER_CONFIGURE = 0x04;
const COMMAND_TRANSFER = 0x05;
const COMMAND_TRANSFER_BLOCK = 0x06;
const COMMAND_PINS = 0x10;
const COMMAND_CLOCK = 0x11;
const COMMAND_SEQUENCE = 0x12;
const COMMAND_SWD_CONFIGURE = 0x13;

/** How long an answer may take, in ms: much longer than it does, but short enough to retry. */
const ANSWER_TIMEOUT_MS = 2000;

const PORT_SWD = 1;
const CLOCK_HZ = 4_000_000;
/** How often the board repeats a transfer that the chip isn't ready for. */
const WAIT_RETRIES = 80;
/** The SWCLK and SWDIO lines. */
const SWD_PINS = 0b11;

/** The bits of a transfer request. */
const ACCESS_PORT = 1;
const READ = 2;

const DP_IDCODE = 0x0 | READ;
const DP_ABORT = 0x0;
const DP_CTRL_STAT = 0x4;
const DP_SELECT = 0x8;
const AP_CSW = 0x0 | ACCESS_PORT;
const AP_TAR = 0x4 | ACCESS_PORT;
const AP_DRW = 0xc | ACCESS_PORT;

const ABORT_CLEAR_ERRORS = 0x1e;
const POWER_UP_REQUEST = 0x50000000;
const POWER_UP_ACK = 0xa0000000;
/** Each poll takes about 2 ms; the chip powers up much faster. */
const MAX_POWER_POLLS = 50;
/** Word accesses that increment the address. */
const CSW_WORDS = 0x23000052;

const ACK_OK = 1;

/** The words that fit into a packet next to its header. */
const WRITE_WORDS = Math.floor((DAPLINK_PACKET_SIZE - 5) / 4);
const READ_WORDS = Math.floor((DAPLINK_PACKET_SIZE - 4) / 4);
/** The address increments only within blocks of this size, in bytes. */
const INCREMENT_BLOCK = 0x400;

/** A register of the chip's debug port or access port, and the value to write to it. */
type Transfer = readonly [request: number, value?: number];

interface Step {
  command: number;
  data: readonly number[];
  onAnswer: (answer: Uint8Array) => void;
}

export class SwdLink {
  constructor(private readonly channel: PacketChannel) {}

  /** Connects to the chip and returns its debug port's ID; `INTERFACE_OUTDATED` without SWD. */
  async connect(): Promise<number> {
    const [, port] = await this.send(COMMAND_CONNECT, [PORT_SWD]);
    if (port !== PORT_SWD) throw new HardwareError('INTERFACE_OUTDATED', 'SWD: not available.');
    await this.send(COMMAND_CLOCK, littleEndian(CLOCK_HZ));
    await this.send(COMMAND_TRANSFER_CONFIGURE, [0, WAIT_RETRIES, 0, 0, 0]);
    await this.send(COMMAND_SWD_CONFIGURE, [0]);
    // A line reset, the switch from JTAG to SWD, another line reset and idle cycles.
    const lineReset = [51, ...Array<number>(7).fill(0xff)];
    for (const sequence of [lineReset, [16, 0x9e, 0xe7], lineReset, [8, 0]]) {
      await this.send(COMMAND_SEQUENCE, sequence);
    }
    const [id] = await this.transfer([DP_IDCODE]);
    await this.transfer(
      [DP_ABORT, ABORT_CLEAR_ERRORS],
      [DP_SELECT, 0],
      [DP_CTRL_STAT, POWER_UP_REQUEST],
    );
    await this.waitForPower();
    await this.transfer([AP_CSW, CSW_WORDS]);
    return id;
  }

  async disconnect(): Promise<void> {
    await this.send(COMMAND_DISCONNECT);
  }

  /** Pulls the SWD lines low or releases them. */
  async holdLines(low: boolean): Promise<void> {
    // The answer comes a USB frame later, so the lines stay like this for at least 1 ms.
    const levels = low ? 0 : SWD_PINS;
    await this.send(COMMAND_PINS, [levels, SWD_PINS, 0, 0, 0, 0]);
  }

  async readWord(address: number): Promise<number> {
    const [value] = await this.transfer([AP_TAR, address], [AP_DRW | READ]);
    return value;
  }

  async writeWord(address: number, value: number): Promise<void> {
    await this.transfer([AP_TAR, address], [AP_DRW, value]);
  }

  async readWords(address: number, count: number): Promise<Uint32Array> {
    const words = new Uint32Array(count);
    await this.run(
      blocks(address, count, READ_WORDS).map(({ start, length, setAddress }) => ({
        setAddress,
        command: COMMAND_TRANSFER_BLOCK,
        data: [0, length, 0, AP_DRW | READ],
        onAnswer: (answer) => {
          checkBlock(answer, length);
          words.set(wordsOf(answer, 4, length), start);
        },
      })),
    );
    return words;
  }

  async writeWords(address: number, words: Uint32Array): Promise<void> {
    await this.run(
      blocks(address, words.length, WRITE_WORDS).map(({ start, length, setAddress }) => ({
        setAddress,
        command: COMMAND_TRANSFER_BLOCK,
        data: [
          ...[0, length, 0, AP_DRW],
          ...Array.from(words.subarray(start, start + length)).flatMap(littleEndian),
        ],
        onAnswer: (answer) => checkBlock(answer, length),
      })),
    );
  }

  /** Waits until the access port can be used. */
  private async waitForPower(): Promise<void> {
    for (let i = 0; i < MAX_POWER_POLLS; i++) {
      const [status] = await this.transfer([DP_CTRL_STAT | READ]);
      if ((status & POWER_UP_ACK) >>> 0 === POWER_UP_ACK) return;
    }
    throw new HardwareError('FLASH_FAILED', 'SWD: no power.');
  }

  private send(command: number, data?: readonly number[]): Promise<Uint8Array> {
    return sendCommand(this.channel, command, data, ANSWER_TIMEOUT_MS);
  }

  /** Makes the transfers and returns the values that were read. */
  private async transfer(...transfers: Transfer[]): Promise<number[]> {
    const step = transferStep(transfers);
    const answer = await this.send(step.command, step.data);
    step.onAnswer(answer);
    const reads = transfers.filter(([request]) => (request & READ) !== 0).length;
    return Array.from(wordsOf(answer, 3, reads));
  }

  /** Sends the packets without waiting for each answer; throws the first error. */
  private async run(steps: ReadonlyArray<Step & { setAddress?: number }>): Promise<void> {
    const inFlight: Array<Promise<void>> = [];
    const errors: unknown[] = [];
    const awaitOldest = async (): Promise<void> => {
      try {
        await inFlight.shift();
      } catch (error) {
        // No answers come any more, or those to other packets.
        if (isCommunicationError(error)) throw error;
        errors.push(error);
      }
    };
    const enqueue = async ({ command, data, onAnswer }: Step): Promise<void> => {
      if (inFlight.length >= this.channel.maxInFlight) await awaitOldest();
      // The chip ignores what is already on its way after an error.
      if (errors.length > 0) return;
      const answered = this.send(command, data).then(onAnswer);
      // A failure counts once it's awaited.
      answered.catch(() => undefined);
      inFlight.push(answered);
    };
    for (const step of steps) {
      if (step.setAddress !== undefined) await enqueue(transferStep([[AP_TAR, step.setAddress]]));
      await enqueue(step);
    }
    while (inFlight.length > 0) await awaitOldest();
    if (errors.length > 0) throw errors[0];
  }
}

function transferStep(transfers: readonly Transfer[]): Step {
  return {
    command: COMMAND_TRANSFER,
    data: [
      0,
      transfers.length,
      ...transfers.flatMap(([request, value]) => [
        request,
        ...(value === undefined ? [] : littleEndian(value)),
      ]),
    ],
    onAnswer: ([, count, ack]) => checkAck(ack, count === transfers.length),
  };
}

function checkBlock(answer: Uint8Array, length: number): void {
  checkAck(answer[3], answer[1] === length && answer[2] === 0);
}

function checkAck(ack: number, complete: boolean): void {
  if (ack !== ACK_OK) throw new HardwareError('FLASH_FAILED', `SWD: acknowledge ${ack}.`);
  // The answer belongs to another packet, as one got lost.
  if (!complete) throw new HardwareError('COMMUNICATION', 'SWD: an answer is missing.');
}

function isCommunicationError(error: unknown): boolean {
  return error instanceof HardwareError && error.code === 'COMMUNICATION';
}

/** Splits words into packets; `setAddress` tells where the address doesn't increment by itself. */
function blocks(
  address: number,
  count: number,
  packetWords: number,
): Array<{ start: number; length: number; setAddress?: number }> {
  const result: Array<{ start: number; length: number; setAddress?: number }> = [];
  let start = 0;
  while (start < count) {
    const at = address + 4 * start;
    const left = (INCREMENT_BLOCK - (at % INCREMENT_BLOCK)) / 4;
    const length = Math.min(packetWords, count - start, left);
    const setAddress = start === 0 || at % INCREMENT_BLOCK === 0 ? at : undefined;
    result.push({ start, length, setAddress });
    start += length;
  }
  return result;
}

function littleEndian(value: number): number[] {
  return [value & 0xff, (value >>> 8) & 0xff, (value >>> 16) & 0xff, value >>> 24];
}

function wordsOf(bytes: Uint8Array, offset: number, count: number): Uint32Array {
  const byteLength = count * 4;
  if (offset < 0 || count < 0 || offset + byteLength > bytes.byteLength) {
    throw new HardwareError('COMMUNICATION', 'Short SWD transfer response.');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset + offset, byteLength);
  return Uint32Array.from({ length: count }, (_, i) => view.getUint32(4 * i, true));
}
