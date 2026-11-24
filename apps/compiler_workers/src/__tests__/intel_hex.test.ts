import { describe, expect, it } from 'vitest';
import { HexOverlapError, bytesToIntelHex, mergeHexFiles, parseHexSegments } from '../intel_hex.js';

const file = (address: number, bytes: number[]): string =>
  `${bytesToIntelHex(address, Buffer.from(bytes), 0x00)}\n:00000001FF\n`;

describe('Intel HEX', () => {
  it('merges files ordered by address, whatever their record length', () => {
    const merged = mergeHexFiles([
      file(0x10001014, [0, 0xc0, 3, 0]),
      ':020000040001F9\r\n:02800000AABB19\r\n:01800200CCB1\r\n:0400000500018000' + '76\r\n',
      file(0, [1, 2]),
    ]);
    expect(merged.endsWith(':00000001FF\n')).toBe(true);
    expect(parseHexSegments(merged)).toEqual([
      { address: 0, data: Buffer.from([1, 2]) },
      { address: 0x18000, data: Buffer.from([0xaa, 0xbb, 0xcc]) },
      { address: 0x10001014, data: Buffer.from([0, 0xc0, 3, 0]) },
    ]);
  });

  it('merges into records of 32 bytes, which DAPLink has room for', () => {
    const data = Array.from({ length: 70 }, (_, i) => i);
    const merged = mergeHexFiles([file(0x100, data)]);
    const records = merged.split('\n').filter((l) => l.slice(7, 9) === '00');
    expect(records.map((l) => l.slice(1, 3))).toEqual(['20', '20', '06']);
    expect(parseHexSegments(merged)).toEqual([{ address: 0x100, data: Buffer.from(data) }]);
  });

  it('rejects overlapping files', () => {
    expect(() => mergeHexFiles([file(0x100, [1, 2, 3]), file(0x102, [4])])).toThrow(
      HexOverlapError,
    );
  });

  it('splits records at 64 KB boundaries', () => {
    const data = Buffer.from(Array.from({ length: 16 }, (_, i) => i));
    const hex = `${bytesToIntelHex(0xfff8, data, 0x00)}\n`;
    expect(hex.split('\n').filter((l) => l.slice(7, 9) === '00')).toHaveLength(2);
    expect(parseHexSegments(hex)).toEqual([{ address: 0xfff8, data }]);
  });

  it('rejects damaged records', () => {
    expect(() => parseHexSegments(':0100000001FF')).toThrow('Invalid HEX record');
    expect(() => parseHexSegments(':0200000001FD')).toThrow('Invalid HEX record');
  });
});
