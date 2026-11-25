const INTEL_HEX_RECORD = /^:[0-9a-fA-F]{10,}$/;

/** Parses Intel HEX into contiguous memory blocks for flashing. */
export function parseIntelHex(hexString: string): {
  startAddress: number;
  data: Uint8Array;
} {
  const lines = hexString.split(/\r?\n/);
  const bytes: number[] = [];
  let startAddress = 0;
  let firstAddressSet = false;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    // Only well-formed records are parsed, so parseInt never silently ignores trailing garbage.
    if (!INTEL_HEX_RECORD.test(line)) continue;
    const byteCount = parseInt(line.slice(1, 3), 16);
    const address = parseInt(line.slice(3, 7), 16);
    const recordType = parseInt(line.slice(7, 9), 16);

    if (recordType === 0x00) {
      if (!firstAddressSet) {
        startAddress = address;
        firstAddressSet = true;
      }
      for (let i = 0; i < byteCount; i++) {
        const b = parseInt(line.slice(9 + i * 2, 11 + i * 2), 16);
        bytes.push(b);
      }
    } else if (recordType === 0x01) {
      break;
    }
  }

  return { startAddress, data: new Uint8Array(bytes) };
}

/** The data of one record of an Intel HEX file. */
export interface HexRecord {
  address: number;
  data: Uint8Array;
}

/** The data records of an Intel HEX file, with their full addresses; throws if it's damaged. */
export function parseHexRecords(hex: string): HexRecord[] {
  const records: HexRecord[] = [];
  let base = 0;
  for (const line of hex.split(/\r?\n/)) {
    if (line === '') continue;
    const bytes = recordBytes(line);
    const type = bytes[3];
    const data = bytes.subarray(4, -1);
    if (type === 0x00) records.push({ address: base + (bytes[1] << 8) + bytes[2], data });
    if (type === 0x01) return records;
    if (type === 0x02) base = ((data[0] << 8) + data[1]) * 0x10;
    if (type === 0x04) base = ((data[0] << 8) + data[1]) * 0x10000;
    // The start address records (0x03, 0x05) don't matter to the boards.
  }
  throw new Error('The HEX file is incomplete.');
}

function recordBytes(line: string): Uint8Array {
  if (!INTEL_HEX_RECORD.test(line) || line.length % 2 === 0) {
    throw new Error(`Invalid HEX record: ${line}`);
  }
  const bytes = Uint8Array.from({ length: (line.length - 1) / 2 }, (_, i) =>
    parseInt(line.slice(1 + 2 * i, 3 + 2 * i), 16),
  );
  const sum = bytes.reduce((total, byte) => total + byte, 0);
  if (bytes.length !== bytes[0] + 5 || (sum & 0xff) !== 0) {
    throw new Error(`Invalid HEX record: ${line}`);
  }
  return bytes;
}
