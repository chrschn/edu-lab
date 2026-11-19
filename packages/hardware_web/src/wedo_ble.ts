/** Builds the GATT output commands of the LEGO WeDo 2.0. */
export const WedoBleProtocol = {
  HUB_SERVICE_UUID: '00001523-1212-efde-1523-785feabcd123',
  IO_SERVICE_UUID: '00004f0e-1212-efde-1523-785feabcd123',
  OUTPUT_CHAR_UUID: '00001565-1212-efde-1523-785feabcd123',

  buildMotorPowerCommand(portId: number, speedPercent: number): Uint8Array {
    const clamped = Math.max(-100, Math.min(100, Math.round(speedPercent)));
    return new Uint8Array([portId & 0xff, 0x01, 0x01, clamped & 0xff]);
  },

  buildPiezoToneCommand(frequencyHz: number, durationMs: number): Uint8Array {
    const freq = Math.max(0, Math.min(65535, Math.round(frequencyHz)));
    const dur = Math.max(0, Math.min(65535, Math.round(durationMs)));
    return new Uint8Array([
      0x05,
      0x02,
      0x04,
      freq & 0xff,
      (freq >> 8) & 0xff,
      dur & 0xff,
      (dur >> 8) & 0xff,
    ]);
  },
};
