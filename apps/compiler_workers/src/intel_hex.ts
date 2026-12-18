/** Reads, writes and merges Intel HEX. */

/** Bytes that follow each other in memory. */
export interface HexSegment {
  address: number;
  data: Buffer;
}

/** Two HEX files that are merged have data at the same address. */
export class HexOverlapError extends Error {
  constructor(readonly address: number) {
    super(`Data overlaps at 0x${address.toString(16)}.`);
    this.name = 'HexOverlapError';
  }
}

const HEX_RECORD = /^:(?:[0-9a-fA-F]{2}){5,}$/;

/** The data of an Intel HEX file, as contiguous segments in file order. */
export function parseHexSegments(hex: string): HexSegment[] {
  const segments: Array<{ address: number; chunks: Buffer[]; end: number }> = [];
  let base = 0;
  for (const line of hex.split(/\r?\n/)) {
    if (line === '') continue;
    if (!HEX_RECORD.test(line)) throw new Error(`Invalid HEX record: ${line}`);
    const bytes = Buffer.from(line.slice(1), 'hex');
    const [length] = bytes;
    const data = bytes.subarray(4, 4 + length);
    const sum = bytes.reduce((total, b) => total + b, 0);
    if (bytes.length !== length + 5 || (sum & 0xff) !== 0) {
      throw new Error(`Invalid HEX record: ${line}`);
    }
    const type = bytes[3];
    if (type === 0x01) break;
    if ((type === 0x02 || type === 0x04) && data.length !== 2) {
      throw new Error(`Invalid HEX record: ${line}`);
    }
    if (type === 0x02) base = data.readUInt16BE(0) * 0x10;
    if (type === 0x04) base = data.readUInt16BE(0) * 0x10000;
    // The start address records (0x03, 0x05) don't matter to the boards.
    if (type !== 0x00) continue;
    const address = base + bytes.readUInt16BE(1);
    const last = segments.at(-1);
    if (last?.end === address) {
      last.chunks.push(data);
      last.end += data.length;
    } else {
      segments.push({ address, chunks: [data], end: address + data.length });
    }
  }
  return segments.map(({ address, chunks }) => ({ address, data: Buffer.concat(chunks) }));
}

/** The data bytes of a merged file's records: the most that DAPLink takes, for a short file. */
const MERGED_RECORD_SIZE = 32;

/** The HEX files as one, ordered by address; throws a `HexOverlapError` if they overlap. */
export function mergeHexFiles(files: readonly string[]): string {
  const segments = files.flatMap(parseHexSegments).sort((a, b) => a.address - b.address);
  for (const [i, { address, data }] of segments.entries()) {
    const next = segments.at(i + 1);
    if (next && next.address < address + data.length) throw new HexOverlapError(next.address);
  }
  const records = segments.map(({ address, data }) =>
    bytesToIntelHex(address, data, 0x00, MERGED_RECORD_SIZE),
  );
  return `${records.join('\n')}\n:00000001FF\n`;
}

/** Intel HEX records of the data, starting with an Extended Linear Address record. */
export function bytesToIntelHex(
  address: number,
  data: Buffer,
  recordType: number,
  recordSize = 16,
): string {
  const elaRecord = (addr: number): string =>
    hexRecord([0x02, 0x00, 0x00, 0x04, (addr >>> 24) & 0xff, (addr >>> 16) & 0xff]);
  let ela = address >>> 16;
  const records = [elaRecord(address)];
  for (let offset = 0; offset < data.length; ) {
    if (address >>> 16 !== ela) {
      ela = address >>> 16;
      records.push(elaRecord(address));
    }
    // A record must not cross the 64 KB boundary of its address record.
    const size = Math.min(recordSize, 0x10000 - (address & 0xffff));
    const chunk = data.subarray(offset, offset + size);
    records.push(
      hexRecord([chunk.length, (address >> 8) & 0xff, address & 0xff, recordType, ...chunk]),
    );
    offset += size;
    address += size;
  }
  return records.join('\n');
}

/** A record of the bytes (length, address, type, data) with its checksum. */
function hexRecord(bytes: number[]): string {
  const sum = bytes.reduce((total, b) => total + b, 0);
  const hex = Buffer.from([...bytes, -sum & 0xff]).toString('hex');
  return `:${hex.toUpperCase()}`;
}
