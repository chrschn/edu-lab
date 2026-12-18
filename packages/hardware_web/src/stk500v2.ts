/**
 * The messages of STK500v2 (an AVRISP mkII), which ISP programmers such as the ProgBob speak, and
 * the commands that program an ATmega328 family chip with them.
 */

const MESSAGE_START = 0x1b;
const TOKEN = 0x0e;
/** Start, sequence number, two length bytes and the token, before the body. */
const HEADER_LENGTH = 5;

/** The commands the lab sends. */
export const STK500V2_COMMAND = {
  SIGN_ON: 0x01,
  LOAD_ADDRESS: 0x06,
  ENTER_PROGMODE_ISP: 0x10,
  LEAVE_PROGMODE_ISP: 0x11,
  CHIP_ERASE_ISP: 0x12,
  PROGRAM_FLASH_ISP: 0x13,
  READ_FLASH_ISP: 0x14,
  READ_SIGNATURE_ISP: 0x1b,
} as const;

/** The first byte after the command in each answer. */
export const STK500V2_STATUS = {
  OK: 0x00,
  TIMEOUT: 0x80,
  RDY_BSY_TIMEOUT: 0x81,
  FAILED: 0xc0,
} as const;

/** A message as it goes over the wire: framed, with its XOR checksum. */
export function encodeStk500v2Message(sequence: number, body: Uint8Array): Uint8Array {
  const message = new Uint8Array(HEADER_LENGTH + body.length + 1);
  message.set([MESSAGE_START, sequence & 0xff, body.length >> 8, body.length & 0xff, TOKEN]);
  message.set(body, HEADER_LENGTH);
  message[message.length - 1] = message.subarray(0, -1).reduce((sum, byte) => sum ^ byte, 0);
  return message;
}

export interface Stk500v2Message {
  sequence: number;
  body: Uint8Array;
}

/** Collects bytes from the wire into messages, skipping bytes that start none. */
export class Stk500v2Decoder {
  private static readonly MAX_BUFFER_BYTES = 131_072;
  private buffer: number[] = [];

  /** The messages that `bytes` complete. */
  push(bytes: Iterable<number>): Stk500v2Message[] {
    for (const byte of bytes) this.buffer.push(byte);
    if (this.buffer.length > Stk500v2Decoder.MAX_BUFFER_BYTES) {
      this.buffer.splice(0, this.buffer.length - Stk500v2Decoder.MAX_BUFFER_BYTES);
    }
    const messages: Stk500v2Message[] = [];
    for (;;) {
      const start = this.buffer.indexOf(MESSAGE_START);
      if (start < 0) {
        this.buffer = [];
        return messages;
      }
      this.buffer.splice(0, start);
      if (this.buffer.length < HEADER_LENGTH) return messages;
      if (this.buffer[4] !== TOKEN) {
        this.buffer.shift();
        continue;
      }
      const length = (this.buffer[2] << 8) | this.buffer[3];
      const total = HEADER_LENGTH + length + 1;
      if (this.buffer.length < total) return messages;
      const message = this.buffer.slice(0, total);
      const checksum = message.reduce((sum, byte) => sum ^ byte, 0);
      if (checksum !== 0) {
        // Not a message after all, or a damaged one: look for the next start.
        this.buffer.shift();
        continue;
      }
      this.buffer.splice(0, total);
      messages.push({
        sequence: message[1],
        body: new Uint8Array(message.slice(HEADER_LENGTH, HEADER_LENGTH + length)),
      });
    }
  }
}

const C = STK500V2_COMMAND;

/** Enters ISP mode with the timings of the ATmega328 family. */
export function enterProgmodeIsp(): Uint8Array {
  // Timeout 205 ms, stabilization 100 ms, command delay 25 ms, 32 sync loops, no byte delay;
  // the chip echoes 0x53 as the third byte of the programming-enable command AC 53 00 00.
  return new Uint8Array([C.ENTER_PROGMODE_ISP, 205, 100, 25, 32, 0, 0x53, 3, 0xac, 0x53, 0, 0]);
}

/** Leaves ISP mode, which lets the chip run its program. */
export function leaveProgmodeIsp(): Uint8Array {
  return new Uint8Array([C.LEAVE_PROGMODE_ISP, 1, 1]);
}

/** Erases the flash, and the EEPROM unless the chip's fuses keep it. */
export function chipEraseIsp(): Uint8Array {
  // Polling RDY/BSY rather than waiting a fixed time: with a fixed 9 ms, the ProgBob's first
  // page write after the erase lost its first word.
  return new Uint8Array([C.CHIP_ERASE_ISP, 11, 1, 0xac, 0x80, 0, 0]);
}

/** Sets the flash address, in 16-bit words, that the next read or write starts at. */
export function loadAddress(wordAddress: number): Uint8Array {
  return new Uint8Array([
    C.LOAD_ADDRESS,
    (wordAddress >>> 24) & 0xff,
    (wordAddress >>> 16) & 0xff,
    (wordAddress >>> 8) & 0xff,
    wordAddress & 0xff,
  ]);
}

/** Writes one flash page at the loaded address, which then moves past it. */
export function programFlashIsp(page: Uint8Array): Uint8Array {
  // Page mode with a write at the end and RDY/BSY polling; load-low, load-high and write-page
  // commands 40 4C 20; erased bytes read FF.
  const header = [C.PROGRAM_FLASH_ISP, page.length >> 8, page.length & 0xff, 0xc1, 6];
  return new Uint8Array([...header, 0x40, 0x4c, 0x20, 0xff, 0xff, ...page]);
}

/** Reads `length` bytes of flash from the loaded address, which then moves past them. */
export function readFlashIsp(length: number): Uint8Array {
  return new Uint8Array([C.READ_FLASH_ISP, length >> 8, length & 0xff, 0x20]);
}

/** Reads signature byte `index`, 0 to 2. */
export function readSignatureIsp(index: number): Uint8Array {
  return new Uint8Array([C.READ_SIGNATURE_ISP, 4, 0x30, 0, index, 0]);
}
