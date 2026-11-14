import { describe, expect, it } from 'vitest';
import { buildStk500v1FlashPackets, parseIntelHex, WedoBleProtocol } from '../index.js';

describe('@edulab/hardware-web', () => {
  it('parses Intel HEX and builds STK500v1 AVR flash packets', () => {
    const sampleHex = [':040000000C943400B8', ':00000001FF'].join('\n');
    const parsed = parseIntelHex(sampleHex);
    expect(parsed.startAddress).toBe(0);
    expect(Array.from(parsed.data)).toEqual([0x0c, 0x94, 0x34, 0x00]);

    const pages = buildStk500v1FlashPackets(parsed.data, 128);
    expect(pages).toHaveLength(1);
    expect(pages[0].loadAddressCmd[0]).toBe(0x55);
    expect(pages[0].progPageCmd[0]).toBe(0x64);
  });

  it('builds LEGO WeDo 2.0 GATT motor and piezo commands', () => {
    const motorCmd = WedoBleProtocol.buildMotorPowerCommand(1, 75);
    expect(Array.from(motorCmd)).toEqual([1, 1, 1, 75]);

    const toneCmd = WedoBleProtocol.buildPiezoToneCommand(440, 500);
    expect(toneCmd[0]).toBe(0x05);
    expect(toneCmd[3] | (toneCmd[4] << 8)).toBe(440);
    expect(toneCmd[5] | (toneCmd[6] << 8)).toBe(500);
  });
});
