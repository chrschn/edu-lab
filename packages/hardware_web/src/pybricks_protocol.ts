/**
 * The Pybricks protocol that hubs with Pybricks firmware speak over every transport: commands,
 * events and the program format.
 */
import { HardwareError, payloadBytes } from './transport.js';
import type { BatteryLevel, DriverEvents, FlashPayload } from './transport.js';

/** Commands sent to the hub. */
export const PybricksCommand = {
  STOP_USER_PROGRAM: 0,
  START_USER_PROGRAM: 1,
  WRITE_USER_PROGRAM_META: 3,
  WRITE_USER_RAM: 4,
} as const;

/** Events the hub sends. */
const EVENT_STATUS_REPORT = 0;
const EVENT_WRITE_STDOUT = 1;

/** Status flags of the hub. */
const STATUS_BATTERY_LOW_VOLTAGE_WARNING = 1 << 0;
const STATUS_BATTERY_LOW_VOLTAGE_SHUTDOWN = 1 << 1;
const STATUS_USER_PROGRAM_RUNNING = 1 << 6;

/** Feature flag that the hub runs programs in the multi-file MicroPython ABI v6 format. */
export const FEATURE_MULTI_MPY_V6 = 1 << 1;

/** The command, the write offset and then the data. */
const RAM_WRITE_HEADER_SIZE = 5;

/** What the hub reports it can do. */
export interface HubCapabilities {
  maxWriteSize: number;
  featureFlags: number;
  maxProgramSize: number;
}

/** Decodes the hub capabilities characteristic. */
export function parseHubCapabilities(view: DataView): HubCapabilities {
  if (view.byteLength < 10) {
    throw new Error(`Hub capabilities payload too short (${view.byteLength} bytes).`);
  }
  return {
    maxWriteSize: view.getUint16(0, true),
    featureFlags: view.getUint32(2, true),
    maxProgramSize: view.getUint32(6, true),
  };
}

/** The battery's charge from the hub's status flags, which don't include its voltage. */
export function batteryLevel(flags: number): BatteryLevel {
  if (flags & STATUS_BATTERY_LOW_VOLTAGE_SHUTDOWN) return 'critical';
  return flags & STATUS_BATTERY_LOW_VOLTAGE_WARNING ? 'low' : 'ok';
}

/** The program in the multi-file format: the size, the name `__main__` and the bytecode. */
export function encodeProgram(mpy: Uint8Array): Uint8Array<ArrayBuffer> {
  const name = new TextEncoder().encode('__main__\0');
  const blob = new Uint8Array(4 + name.length + mpy.length);
  new DataView(blob.buffer).setUint32(0, mpy.length, true);
  blob.set(name, 4);
  blob.set(mpy, 4 + name.length);
  return blob;
}

/** Sets the size of the program; 0 invalidates it while it is written. */
export function programMetaCommand(size: number): Uint8Array<ArrayBuffer> {
  const command = new Uint8Array(5);
  command[0] = PybricksCommand.WRITE_USER_PROGRAM_META;
  new DataView(command.buffer).setUint32(1, size, true);
  return command;
}

/** Writes part of the program at its offset. */
export function writeRamCommand(offset: number, data: Uint8Array): Uint8Array<ArrayBuffer> {
  const command = new Uint8Array(RAM_WRITE_HEADER_SIZE + data.length);
  command[0] = PybricksCommand.WRITE_USER_RAM;
  new DataView(command.buffer).setUint32(1, offset, true);
  command.set(data, RAM_WRITE_HEADER_SIZE);
  return command;
}

/** Sends one command and resolves once the hub has accepted it. */
export type SendCommand = (command: Uint8Array<ArrayBuffer>) => Promise<void>;

function sameBytes(a: Uint8Array | null, b: Uint8Array): boolean {
  return a !== null && a.length === b.length && a.every((byte, i) => byte === b[i]);
}

/** Runs programs on one connected hub and reports what its events say. */
export class PybricksProgramRunner {
  private readonly stdout = new TextDecoder();
  /** The program last written to the hub, which is still there to start again. */
  private written: Uint8Array | null = null;
  private sending = false;
  private running = false;
  /** The last reported battery level; null until the first status report. */
  private battery: BatteryLevel | null = null;

  constructor(private readonly events: DriverEvents) {}

  /** Writes the program unless the hub has it already, then starts it. */
  async run(
    send: SendCommand,
    capabilities: HubCapabilities,
    payload: FlashPayload,
    onProgress?: (fraction: number) => void,
  ): Promise<void> {
    if (this.sending) throw new HardwareError('BUSY');
    // Pybricks hubs only run bytecode.
    if (!payload.compiledBase64) throw new HardwareError('NOT_SUPPORTED', 'No compiled program.');
    const blob = encodeProgram(payloadBytes(payload));
    if (blob.length > capabilities.maxProgramSize) throw new HardwareError('PROGRAM_TOO_LARGE');

    this.sending = true;
    try {
      await send(new Uint8Array([PybricksCommand.STOP_USER_PROGRAM]));
      if (!sameBytes(this.written, blob)) {
        this.written = null;
        await send(programMetaCommand(0));
        const chunkSize = capabilities.maxWriteSize - RAM_WRITE_HEADER_SIZE;
        for (let offset = 0; offset < blob.length; offset += chunkSize) {
          await send(writeRamCommand(offset, blob.subarray(offset, offset + chunkSize)));
          onProgress?.(Math.min(1, (offset + chunkSize) / blob.length));
        }
        await send(programMetaCommand(blob.length));
        this.written = blob;
      }
      onProgress?.(1);
      await send(new Uint8Array([PybricksCommand.START_USER_PROGRAM]));
    } finally {
      this.sending = false;
    }
  }

  batteryLevel(): BatteryLevel | undefined {
    return this.battery ?? undefined;
  }

  /** Emits the driver events of a hub event: program state, battery and printed text. */
  handleEvent(event: Uint8Array): void {
    if (event.length === 0) return;
    switch (event[0]) {
      case EVENT_STATUS_REPORT: {
        if (event.length < 5) return;
        const flags = new DataView(event.buffer, event.byteOffset + 1, 4).getUint32(0, true);
        const battery = batteryLevel(flags);
        if (battery !== this.battery) {
          this.battery = battery;
          this.events.emit({ kind: 'battery', level: battery });
        }
        const running = (flags & STATUS_USER_PROGRAM_RUNNING) !== 0;
        if (running !== this.running) {
          this.running = running;
          this.events.emit({ kind: 'running', running });
        }
        return;
      }
      case EVENT_WRITE_STDOUT:
        this.events.emit({
          kind: 'output',
          text: this.stdout.decode(event.subarray(1), { stream: true }),
        });
    }
  }

  /** Forgets the hub after it was disconnected. */
  reset(): void {
    this.written = null;
    this.running = false;
    this.battery = null;
  }
}
