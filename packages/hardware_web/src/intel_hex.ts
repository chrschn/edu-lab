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
