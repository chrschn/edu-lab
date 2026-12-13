/** DAPLink's vendor commands that flash a program as it would be copied to the board's drive. */
import { HardwareError } from './transport.js';

/** The size of DAPLink's packets in bytes. */
export const DAPLINK_PACKET_SIZE = 64;
/** A packet holds the command, the number of bytes and then the data. */
const CHUNK_SIZE = DAPLINK_PACKET_SIZE - 2;

const COMMAND_UART_CONFIGURE = 0x82;
const COMMAND_UART_READ = 0x83;
const COMMAND_RESET = 0x89;
const COMMAND_OPEN = 0x8a;
const COMMAND_CLOSE = 0x8b;
const COMMAND_WRITE = 0x8c;
/** The answer to a command that the firmware doesn't have. */
const UNKNOWN_COMMAND = 0xff;

const STREAM_TYPE_HEX = 1;

const STATUS_OK = 0;
/** The program is complete: in firmware up to 0253, and from 0254 on. */
const STATUS_DONE: readonly number[] = [16, 19];
/** The program may be complete; the numbers are from the same versions. */
const STATUS_DONE_OR_CONTINUE: readonly number[] = [17, 20];

/** How long the board may take to answer, in ms; erasing the flash memory takes the longest. */
const ANSWER_TIMEOUT_MS = 10_000;

/** A connection to the board that takes packets, whose answers come in the same order. */
export interface PacketChannel {
  /** How many packets may wait for their answers at a time. */
  readonly maxInFlight: number;
  /** Sends a packet to the board and returns its answer. */
  exchange(packet: Uint8Array<ArrayBuffer>): Promise<Uint8Array>;
}

/** Whether the board may have sent the answer in reply to the packet. */
export function isAnswerTo(packet: Uint8Array, answer: Uint8Array): boolean {
  return answer[0] === packet[0] || answer[0] === UNKNOWN_COMMAND;
}

/** Writes the Intel HEX file to the board and restarts it. */
export async function flashHex(
  channel: PacketChannel,
  hex: Uint8Array,
  onProgress?: (fraction: number) => void,
): Promise<void> {
  const open = () => command(channel, COMMAND_OPEN, [STREAM_TYPE_HEX, 0, 0, 0]);
  if ((await open()) !== STATUS_OK) {
    // A transfer that was cut off leaves the stream open, which refuses a new one.
    await command(channel, COMMAND_CLOSE);
    const status = await open();
    if (status !== STATUS_OK) throw new HardwareError('FLASH_FAILED', `Open: status ${status}.`);
  }
  const writeError = await writeHex(channel, hex, onProgress);
  const closeStatus = await command(channel, COMMAND_CLOSE);
  if (writeError !== undefined) throw new HardwareError('FLASH_FAILED', writeError);
  if (closeStatus !== STATUS_OK) {
    throw new HardwareError('FLASH_FAILED', `Close: status ${closeStatus}.`);
  }
  // Its answer isn't a status: 1 on success in some versions.
  await command(channel, COMMAND_RESET);
}

/** Writes the file in chunks; returns why the board refused one, if it did. */
async function writeHex(
  channel: PacketChannel,
  hex: Uint8Array,
  onProgress?: (fraction: number) => void,
): Promise<string | undefined> {
  const inFlight: Array<{ offset: number; end: number; status: Promise<number> }> = [];
  let sent = 0;
  let percent = 0;
  let done = false;
  let writeError: string | undefined;
  for (;;) {
    // The EOF record ends the file, so no packet follows the one that completes the program.
    while (
      sent < hex.length &&
      !done &&
      writeError === undefined &&
      inFlight.length < channel.maxInFlight
    ) {
      const chunk = hex.subarray(sent, sent + CHUNK_SIZE);
      const status = command(channel, COMMAND_WRITE, [chunk.length, ...chunk]);
      // A failure counts once the status is awaited, which an earlier one may prevent.
      status.catch(() => undefined);
      inFlight.push({ offset: sent, end: sent + chunk.length, status });
      sent += chunk.length;
    }
    const oldest = inFlight.shift();
    if (!oldest) break;
    const status = await oldest.status;
    // The board refuses packets that were already on their way then.
    if (done || writeError !== undefined) continue;
    if (STATUS_DONE.includes(status)) {
      done = true;
      continue;
    }
    if (status !== STATUS_OK && !STATUS_DONE_OR_CONTINUE.includes(status)) {
      writeError = `Write at ${oldest.offset}: status ${status}.`;
      continue;
    }
    // A file has thousands of chunks, so only whole percents are reported.
    const reached = Math.floor((oldest.end / hex.length) * 100);
    if (reached > percent) {
      percent = reached;
      onProgress?.(percent / 100);
    }
  }
  if (writeError === undefined && percent < 100) onProgress?.(1);
  return writeError;
}

/** Sets the baud rate of the bridge between the board's chip's UART and the computer. */
export async function setUartBaudRate(channel: PacketChannel, baudRate: number): Promise<void> {
  const bytes = [0, 8, 16, 24].map((shift) => (baudRate >>> shift) & 0xff);
  await sendCommand(channel, COMMAND_UART_CONFIGURE, bytes);
}

/** The bytes the board's chip sent on its UART since the last read, at most 62. */
export async function readUart(channel: PacketChannel): Promise<Uint8Array> {
  const answer = await sendCommand(channel, COMMAND_UART_READ);
  return answer.subarray(2, 2 + answer[1]);
}

/** Sends a command and returns the status byte of the answer. */
async function command(
  channel: PacketChannel,
  id: number,
  data?: readonly number[],
): Promise<number> {
  return (await sendCommand(channel, id, data))[1];
}

/** Sends a command and returns the answer, which starts with the command. */
export async function sendCommand(
  channel: PacketChannel,
  id: number,
  data: readonly number[] = [],
  timeoutMs = ANSWER_TIMEOUT_MS,
): Promise<Uint8Array> {
  const packet = new Uint8Array(DAPLINK_PACKET_SIZE);
  packet.set([id, ...data]);
  const answer = await withTimeout(channel.exchange(packet), timeoutMs);
  if (answer[0] === UNKNOWN_COMMAND) throw new HardwareError('INTERFACE_OUTDATED');
  if (answer[0] !== id) {
    throw new HardwareError('COMMUNICATION', `Answer ${answer[0]} to command ${id}.`);
  }
  return answer;
}

/** Rejects if the board doesn't answer in time, since the browser waits without limit. */
async function withTimeout<T>(answer: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(
      () => reject(new HardwareError('COMMUNICATION', 'The board did not answer.')),
      timeoutMs,
    );
  });
  try {
    return await Promise.race([answer, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
