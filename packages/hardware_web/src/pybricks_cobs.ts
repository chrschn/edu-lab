/*
 * Ported from the Pybricks firmware (https://github.com/pybricks/pybricks-micropython),
 * Copyright (c) 2018-2026 The Pybricks Authors. SPDX-License-Identifier: MIT; the license text is
 * in THIRD_PARTY_NOTICES.md. Changed by EDU Lab: rewritten in TypeScript.
 */
/**
 * The framing of Pybricks messages on serial ports (USB and Bluetooth RFCOMM): the SPIKE Prime
 * variant of Consistent Overhead Byte Stuffing, ported from the Pybricks firmware (`pbio/cobs.c`).
 */

/** Ends every frame. */
const DELIMITER = 0x02;
/** May start a frame of high priority, which the hub never sends. */
const DELIMITER_HIGH_PRIORITY = 0x01;
/** Every encoded byte is XORed with this, so that frames never contain it. */
const XOR = 0x03;
/** The highest byte value that is escaped. */
const MAX_ESCAPED = 0x02;
const CODE_OFFSET = 2;
const MAX_BLOCK_SIZE = 84;
/** The code word of a full block that no escaped value ends. */
const NO_DELIMITER = 0xff;
/** Longer frames are dropped; the hub's messages are much shorter. */
const MAX_FRAME_SIZE = 4096;

/** A message: its type, which is encoded ahead of the payload, and the payload. */
export interface PybricksFrame {
  type: number;
  payload: Uint8Array;
}

/** Encodes the message type and payload as one frame, including its delimiter. */
export function encodeFrame(type: number, payload: Uint8Array): Uint8Array<ArrayBuffer> {
  const out: number[] = [];
  // Each block starts with a code word, which is filled in once the block ends.
  let codeIndex = out.push(NO_DELIMITER) - 1;
  let block = 1;
  for (let i = 0; i <= payload.length; i++) {
    const byte = i === 0 ? type : (payload[i - 1] ?? 0);
    if (byte > MAX_ESCAPED) {
      out.push(byte);
      block++;
    }
    if (byte <= MAX_ESCAPED || block > MAX_BLOCK_SIZE) {
      // The code word holds both the block size and the escaped value that ended it.
      if (byte <= MAX_ESCAPED) out[codeIndex] = byte * MAX_BLOCK_SIZE + block + CODE_OFFSET;
      codeIndex = out.push(NO_DELIMITER) - 1;
      block = 1;
    }
  }
  out[codeIndex] = block + CODE_OFFSET;
  const frame = new Uint8Array(out.length + 1);
  out.forEach((byte, i) => (frame[i] = byte ^ XOR));
  frame[out.length] = DELIMITER;
  return frame;
}

/** The escaped value that ends a block, if any, and the block's size with its code word. */
function unescape(code: number): { value: number | undefined; block: number } {
  if (code === NO_DELIMITER) return { value: undefined, block: MAX_BLOCK_SIZE + 1 };
  const offset = code - CODE_OFFSET;
  const block = offset % MAX_BLOCK_SIZE;
  // A full block that ends in an escaped value borrows from the value.
  if (block === 0) return { value: Math.floor(offset / MAX_BLOCK_SIZE) - 1, block: MAX_BLOCK_SIZE };
  return { value: Math.floor(offset / MAX_BLOCK_SIZE), block };
}

/** Decodes one frame without its delimiter; undefined if it is empty or malformed. */
export function decodeFrame(frame: Uint8Array): PybricksFrame | undefined {
  let i = frame[0] === DELIMITER_HIGH_PRIORITY ? 1 : 0;
  if (i >= frame.length) return undefined;
  const out: number[] = [];
  let { value, block } = unescape((frame[i++] ?? 0) ^ XOR);
  while (i < frame.length) {
    const byte = (frame[i++] ?? 0) ^ XOR;
    if (--block > 0) {
      out.push(byte);
      continue;
    }
    if (value !== undefined) out.push(value);
    ({ value, block } = unescape(byte));
  }
  const [type, ...payload] = out;
  return type === undefined || type > 0xff
    ? undefined
    : { type, payload: Uint8Array.from(payload) };
}

/** Splits the bytes received from a serial port into frames. */
export class FrameDecoder {
  private frame: number[] = [];
  private overflow = false;

  /** The messages that the bytes complete; incomplete ones wait for more bytes. */
  push(bytes: Uint8Array): PybricksFrame[] {
    const frames: PybricksFrame[] = [];
    for (const byte of bytes) {
      if (byte !== DELIMITER) {
        if (this.frame.length < MAX_FRAME_SIZE) this.frame.push(byte);
        else this.overflow = true;
        continue;
      }
      const decoded = this.overflow ? undefined : decodeFrame(Uint8Array.from(this.frame));
      if (decoded) frames.push(decoded);
      this.frame = [];
      this.overflow = false;
    }
    return frames;
  }
}
