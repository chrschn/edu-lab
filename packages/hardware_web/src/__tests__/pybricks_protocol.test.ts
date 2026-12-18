import { describe, expect, it } from 'vitest';
import type { DriverEvent } from '../index.js';
import {
  DriverEvents,
  PybricksProgramRunner,
  batteryLevel,
  encodeProgram,
  parseHubCapabilities,
  programMetaCommand,
  writeRamCommand,
} from '../index.js';

/** Hub capabilities: the write size, the feature flags and the program size. */
function capabilities(
  maxWriteSize: number,
  featureFlags: number,
  maxProgramSize: number,
): DataView {
  const view = new DataView(new ArrayBuffer(10));
  view.setUint16(0, maxWriteSize, true);
  view.setUint32(2, featureFlags, true);
  view.setUint32(6, maxProgramSize, true);
  return view;
}

describe('the Pybricks protocol', () => {
  it('encodes programs, commands and capabilities', () => {
    expect([...encodeProgram(new Uint8Array([0x4d, 6]))]).toEqual([
      2,
      0,
      0,
      0,
      ...new TextEncoder().encode('__main__'),
      0,
      0x4d,
      6,
    ]);
    expect([...programMetaCommand(0x0102)]).toEqual([3, 2, 1, 0, 0]);
    expect([...writeRamCommand(0x10, new Uint8Array([7, 8]))]).toEqual([4, 0x10, 0, 0, 0, 7, 8]);
    expect(parseHubCapabilities(capabilities(158, 3, 261512))).toEqual({
      maxWriteSize: 158,
      featureFlags: 3,
      maxProgramSize: 261512,
    });
    expect(batteryLevel(1 << 6)).toBe('ok');
    expect(batteryLevel(0b01)).toBe('low');
    expect(batteryLevel(0b11)).toBe('critical');
    expect(() => parseHubCapabilities(new DataView(new ArrayBuffer(4)))).toThrow(/too short/);
  });
});
describe('PybricksProgramRunner', () => {
  it('reads events that start inside a larger buffer', () => {
    const events = new DriverEvents();
    const seen: DriverEvent[] = [];
    events.subscribe((event) => seen.push(event));
    const runner = new PybricksProgramRunner(events);

    const message = new Uint8Array([0xaa, 0, 0x41, 0, 0, 0, 0, 0]);
    runner.handleEvent(message.subarray(1));
    const text = new Uint8Array([0xaa, 1, ...new TextEncoder().encode('hi')]);
    runner.handleEvent(text.subarray(1));

    expect(seen).toEqual([
      { kind: 'battery', level: 'low' },
      { kind: 'running', running: true },
      { kind: 'output', text: 'hi' },
    ]);
    expect(runner.batteryLevel()).toBe('low');
  });
});
