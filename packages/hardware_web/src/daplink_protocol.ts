/** DAPLink's vendor commands that flash a program as it would be copied to the board's drive. */
import { HardwareError } from './transport.js';

/** The size of DAPLink's packets in bytes. */
export const DAPLINK_PACKET_SIZE = 64;
/** A packet holds the command, the number of bytes and then the data. */
const CHUNK_SIZE = DAPLINK_PACKET_SIZE - 2;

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

/** Sends a packet to the board and returns its answer. */
export type PacketExchange = (packet: Uint8Array<ArrayBuffer>) => Promise<Uint8Array>;

/** Writes the Intel HEX file to the board and restarts it. */
export async function flashHex(
  exchange: PacketExchange,
  hex: Uint8Array,
  onProgress?: (fraction: number) => void,
): Promise<void> {
  const open = () => command(exchange, COMMAND_OPEN, [STREAM_TYPE_HEX, 0, 0, 0]);
  if ((await open()) !== STATUS_OK) {
    // A transfer that was cut off leaves the stream open, which refuses a new one.
    await command(exchange, COMMAND_CLOSE);
    const status = await open();
    if (status !== STATUS_OK) throw new HardwareError('FLASH_FAILED', `Open: status ${status}.`);
  }
  const writeError = await writeHex(exchange, hex, onProgress);
  const closeStatus = await command(exchange, COMMAND_CLOSE);
  if (writeError !== undefined) throw new HardwareError('FLASH_FAILED', writeError);
  if (closeStatus !== STATUS_OK) {
    throw new HardwareError('FLASH_FAILED', `Close: status ${closeStatus}.`);
  }
  // Its answer isn't a status: 1 on success in some versions.
  await command(exchange, COMMAND_RESET);
}

/** Writes the file in chunks; returns why the board refused one, if it did. */
async function writeHex(
  exchange: PacketExchange,
  hex: Uint8Array,
  onProgress?: (fraction: number) => void,
): Promise<string | undefined> {
  let percent = 0;
  for (let offset = 0; offset < hex.length; offset += CHUNK_SIZE) {
    const chunk = hex.subarray(offset, offset + CHUNK_SIZE);
    const status = await command(exchange, COMMAND_WRITE, [chunk.length, ...chunk]);
    if (STATUS_DONE.includes(status)) break;
    if (status !== STATUS_OK && !STATUS_DONE_OR_CONTINUE.includes(status)) {
      return `Write at ${offset}: status ${status}.`;
    }
    // A file has thousands of chunks, so only whole percents are reported.
    const reached = Math.floor(((offset + chunk.length) / hex.length) * 100);
    if (reached > percent) {
      percent = reached;
      onProgress?.(percent / 100);
    }
  }
  if (percent < 100) onProgress?.(1);
  return undefined;
}

/** Sends a command and returns the status byte of the answer. */
async function command(
  exchange: PacketExchange,
  id: number,
  data: readonly number[] = [],
): Promise<number> {
  const packet = new Uint8Array(DAPLINK_PACKET_SIZE);
  packet.set([id, ...data]);
  const answer = await exchange(packet);
  if (answer[0] === UNKNOWN_COMMAND) throw new HardwareError('INTERFACE_OUTDATED');
  if (answer[0] !== id) {
    throw new HardwareError('COMMUNICATION', `Answer ${answer[0]} to command ${id}.`);
  }
  return answer[1];
}
