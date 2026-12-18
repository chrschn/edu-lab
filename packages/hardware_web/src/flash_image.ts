/** The flash image of a compiled program, for drivers that program a chip page by page. */
import type { HexRecord } from './intel_hex.js';
import { parseHexRecords } from './intel_hex.js';
import { HardwareError } from './transport.js';
import type { FlashPayload } from './transport.js';

/** Hard upper bound on flash-image allocation (2 MiB) when no chip flash limit is passed. */
const DEFAULT_MAX_FLASH_BYTES = 2 * 1024 * 1024;

/** The program's bytes from address 0, unused gaps erased, bounded by `maxBytes` before allocation. */
export function hexFlashImage(
  payload: FlashPayload,
  maxBytes = DEFAULT_MAX_FLASH_BYTES,
): Uint8Array {
  if (!payload.compiledBase64) throw new HardwareError('FLASH_FAILED', 'The program is no HEX.');
  const records = hexRecords(atob(payload.compiledBase64));
  let end = 0;
  for (const record of records) {
    const recordEnd = record.address + record.data.length;
    if (recordEnd > maxBytes) throw new HardwareError('PROGRAM_TOO_LARGE');
    if (recordEnd > end) end = recordEnd;
  }
  const image = new Uint8Array(end).fill(0xff);
  for (const { address, data } of records) image.set(data, address);
  return image;
}

function hexRecords(hexFile: string): HexRecord[] {
  try {
    return parseHexRecords(hexFile);
  } catch (error) {
    throw new HardwareError('FLASH_FAILED', String(error));
  }
}

/** The bytes as hex digits, for messages. */
export function hexBytes(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(' ');
}
