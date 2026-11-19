/** Builds the STK500v1 page-load packets of AVR boards. */
export function buildStk500v1FlashPackets(
  firmwareBytes: Uint8Array,
  pageSize = 128,
): Array<{ loadAddressCmd: Uint8Array; progPageCmd: Uint8Array }> {
  const pages: Array<{ loadAddressCmd: Uint8Array; progPageCmd: Uint8Array }> = [];
  const STK_LOAD_ADDRESS = 0x55;
  const STK_PROG_PAGE = 0x64;
  const CRC_EOP = 0x20;

  for (let offset = 0; offset < firmwareBytes.length; offset += pageSize) {
    const chunk = firmwareBytes.subarray(offset, Math.min(offset + pageSize, firmwareBytes.length));
    const wordAddr = offset >> 1;
    const loadAddressCmd = new Uint8Array([
      STK_LOAD_ADDRESS,
      wordAddr & 0xff,
      (wordAddr >> 8) & 0xff,
      CRC_EOP,
    ]);
    const progPageCmd = new Uint8Array(4 + chunk.length + 1);
    progPageCmd[0] = STK_PROG_PAGE;
    progPageCmd[1] = (chunk.length >> 8) & 0xff;
    progPageCmd[2] = chunk.length & 0xff;
    progPageCmd[3] = 0x46; // 'F' Flash memory
    progPageCmd.set(chunk, 4);
    progPageCmd[4 + chunk.length] = CRC_EOP;
    pages.push({ loadAddressCmd, progPageCmd });
  }
  return pages;
}
