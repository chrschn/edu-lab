import { describe, expect, it } from 'vitest';
import { FrameDecoder, decodeFrame, encodeFrame } from '../index.js';

const DELIMITER = 0x02;

/** Payloads that end blocks in every way: escaped values, full blocks, and both at once. */
const PAYLOADS: Record<string, number[]> = {
  empty: [],
  escapes: [7, 0, 1, 2, 3, 255],
  'only escapes': [0, 0, 1, 2, 2],
  'one block': Array.from({ length: 83 }, () => 0x41),
  'full block and escape': [...Array.from({ length: 83 }, () => 0x41), 0],
  'two blocks': Array.from({ length: 84 }, () => 0x41),
  long: Array.from({ length: 300 }, (_, i) => (i % 7 === 0 ? i % 3 : (i * 13) & 0xff)),
};

describe('the Pybricks serial framing', () => {
  it('encodes a subscription as the firmware does', () => {
    // Traced through the firmware's encoder: code words 87, 87 and 3, XORed with 3.
    expect([...encodeFrame(1, new Uint8Array([1]))]).toEqual([84, 84, 0, DELIMITER]);
  });

  it.each(Object.entries(PAYLOADS))('decodes what it encodes: %s', (_name, payload) => {
    const frame = encodeFrame(2, Uint8Array.from(payload));
    // Only the delimiter ends a frame, and no byte is ever the XOR value.
    expect(frame.indexOf(DELIMITER)).toBe(frame.length - 1);
    expect(frame.includes(0x03)).toBe(false);
    expect(decodeFrame(frame.subarray(0, -1))).toEqual({
      type: 2,
      payload: Uint8Array.from(payload),
    });
  });

  it('splits a byte stream into frames, however it arrives', () => {
    const stream = new Uint8Array([
      ...encodeFrame(1, new Uint8Array([5, 0, 0, 0, 0])),
      ...encodeFrame(2, new Uint8Array([1, 104, 105])),
    ]);
    const decoder = new FrameDecoder();
    const frames = [...stream].flatMap((byte) => decoder.push(new Uint8Array([byte])));
    expect(frames).toEqual([
      { type: 1, payload: new Uint8Array([5, 0, 0, 0, 0]) },
      { type: 2, payload: new Uint8Array([1, 104, 105]) },
    ]);
  });

  it('skips empty frames and resynchronizes after an oversized one', () => {
    const decoder = new FrameDecoder();
    expect(decoder.push(new Uint8Array([DELIMITER, DELIMITER]))).toEqual([]);
    expect(decoder.push(new Uint8Array(5000).fill(0x41))).toEqual([]);
    expect(decoder.push(new Uint8Array([DELIMITER]))).toEqual([]);
    expect(decoder.push(encodeFrame(3, new Uint8Array([9])))).toEqual([
      { type: 3, payload: new Uint8Array([9]) },
    ]);
  });
});
