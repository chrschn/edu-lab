/** Flashes the nRF51 of a board over SWD, which needs no flash commands in its firmware. */
import type { PacketChannel } from './daplink_protocol.js';
import type { HexRecord } from './intel_hex.js';
import { SwdLink } from './swd_link.js';
import { HardwareError } from './transport.js';

/** The debug port of Cortex-M0 chips. */
const CORTEX_M0_ID = 0x0bb11477;

const PAGE_SIZE = 0x400;
const FLASH_SIZE = 0x40000;
/** The registers for customer settings, in flash memory of their own. */
const UICR = 0x10001000;
const UICR_SIZE = 0x100;
/** The chip's page size in bytes and its number of pages. */
const FICR_CODEPAGESIZE = 0x10000010;
const FICR_CODESIZE = 0x10000014;

const NVMC_READY = 0x4001e400;
const NVMC_CONFIG = 0x4001e504;
const NVMC_ERASEALL = 0x4001e50c;
const CONFIG_READ = 0;
const CONFIG_WRITE = 1;
const CONFIG_ERASE = 2;

const POWER_RESET = 0x40000544;

const AIRCR = 0xe000ed0c;
const AIRCR_RESET = 0x05fa0004;
const DHCSR = 0xe000edf0;
const DHCSR_HALT = 0xa05f0003;
const DHCSR_IS_HALTED = 0x00020000;
const DEMCR = 0xe000edfc;
const DEMCR_HALT_AFTER_RESET = 1;

/** Each poll takes about 2 ms; erasing the whole chip takes about 20 ms. */
const MAX_POLLS = 500;

const EMPTY_WORD = 0xffffffff;

/** Writes the program to the chip and restarts it, if it is an nRF51; returns whether it is. */
export async function flashNrf51(
  channel: PacketChannel,
  records: readonly HexRecord[],
  onProgress?: (fraction: number) => void,
): Promise<boolean> {
  const swd = new SwdLink(channel);
  try {
    if (!(await isNrf51(swd))) {
      // Fails if the firmware has no SWD at all.
      await swd.disconnect().catch(() => undefined);
      return false;
    }
    const { pages, settings } = programOf(records);
    await haltAfterReset(swd);
    await swd.writeWord(NVMC_CONFIG, CONFIG_ERASE);
    await swd.writeWord(NVMC_ERASEALL, 1);
    await waitFor(swd, NVMC_READY, 1);

    let done = 0;
    let percent = 0;
    const onPage = (): void => {
      // As many pages are checked as are written.
      const reached = Math.floor((++done / (2 * pages.size)) * 100);
      if (reached > percent) onProgress?.((percent = reached) / 100);
    };
    await swd.writeWord(NVMC_CONFIG, CONFIG_WRITE);
    for (const [address, words] of pages) {
      await swd.writeWords(address, words);
      onPage();
    }
    for (const [address, value] of settings) {
      await swd.writeWord(address, value);
      await waitFor(swd, NVMC_READY, 1);
    }
    await waitFor(swd, NVMC_READY, 1);
    await swd.writeWord(NVMC_CONFIG, CONFIG_READ);

    for (const [address, words] of pages) {
      const written = await swd.readWords(address, words.length);
      if (words.some((word, i) => written[i] !== word)) throw wrongData(address);
      onPage();
    }
    for (const [address, value] of settings) {
      if ((await swd.readWord(address)) !== value) throw wrongData(address);
    }
    await restart(swd);
    return true;
  } catch (error) {
    // Without a connection, waiting for another answer would take long.
    const connected = error instanceof HardwareError && error.code !== 'COMMUNICATION';
    if (connected) await swd.disconnect().catch(() => undefined);
    throw error;
  }
}

async function isNrf51(swd: SwdLink): Promise<boolean> {
  try {
    return (
      (await swd.connect()) === CORTEX_M0_ID &&
      (await swd.readWord(FICR_CODEPAGESIZE)) === PAGE_SIZE &&
      (await swd.readWord(FICR_CODESIZE)) === FLASH_SIZE / PAGE_SIZE
    );
  } catch (error) {
    // Only without SWD, since a transfer can also fail with an nRF51.
    if (error instanceof HardwareError && error.code === 'INTERFACE_OUTDATED') return false;
    throw error;
  }
}

/** Resets the chip and stops it before its program runs. */
async function haltAfterReset(swd: SwdLink): Promise<void> {
  await swd.writeWord(DHCSR, DHCSR_HALT);
  await swd.writeWord(DEMCR, DEMCR_HALT_AFTER_RESET);
  await swd.writeWord(AIRCR, AIRCR_RESET);
  await waitFor(swd, DHCSR, DHCSR_IS_HALTED);
  await swd.writeWord(DEMCR, 0);
}

/** Resets the chip with its reset pin, the SWDIO line, as only that ends its debug mode. */
async function restart(swd: SwdLink): Promise<void> {
  await swd.writeWord(POWER_RESET, 1);
  await swd.holdLines(true);
  await swd.holdLines(false);
  await swd.disconnect();
}

async function waitFor(swd: SwdLink, address: number, mask: number): Promise<void> {
  for (let i = 0; i < MAX_POLLS; i++) {
    if (((await swd.readWord(address)) & mask) !== 0) return;
  }
  throw new HardwareError('FLASH_FAILED', `SWD: 0x${address.toString(16)} is not ready.`);
}

function wrongData(address: number): HardwareError {
  return new HardwareError('FLASH_FAILED', `Wrong data in 0x${address.toString(16)}.`);
}

interface Program {
  /** The flash pages that aren't empty, by address. */
  pages: Map<number, Uint32Array>;
  /** The UICR words that aren't empty, by address. */
  settings: Map<number, number>;
}

function programOf(records: readonly HexRecord[]): Program {
  const flash = new Uint8Array(FLASH_SIZE).fill(0xff);
  const uicr = new Uint8Array(UICR_SIZE).fill(0xff);
  for (const { address, data } of records) {
    const end = address + data.length;
    if (end <= FLASH_SIZE) {
      flash.set(data, address);
    } else if (address >= UICR && end <= UICR + UICR_SIZE) {
      uicr.set(data, address - UICR);
    } else {
      throw new HardwareError('PROGRAM_TOO_LARGE', `No memory at 0x${address.toString(16)}.`);
    }
  }
  const pages = new Map<number, Uint32Array>();
  for (let address = 0; address < FLASH_SIZE; address += PAGE_SIZE) {
    const words = littleEndianWords(flash.subarray(address, address + PAGE_SIZE));
    if (words.some((word) => word !== EMPTY_WORD)) pages.set(address, words);
  }
  const settings = new Map<number, number>();
  for (const [i, word] of littleEndianWords(uicr).entries()) {
    if (word !== EMPTY_WORD) settings.set(UICR + 4 * i, word);
  }
  return { pages, settings };
}

function littleEndianWords(bytes: Uint8Array): Uint32Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  return Uint32Array.from({ length: bytes.length / 4 }, (_, i) => view.getUint32(4 * i, true));
}
