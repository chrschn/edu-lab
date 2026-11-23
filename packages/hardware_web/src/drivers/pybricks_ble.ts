/**
 * Runs programs on hubs with Pybricks firmware (3.2 or later) over Bluetooth.
 */
import type { TransportDescriptor } from '@edulab/protocol';
import { DriverEvents, HardwareError, payloadBytes } from '../transport.js';
import type {
  BatteryLevel,
  DriverEventListener,
  FlashPayload,
  HardwareTransportDriver,
} from '../transport.js';
import { browserBluetooth } from '../web_bluetooth.js';
import type { BleApi, BleCharacteristic, BleDevice } from '../web_bluetooth.js';

export const PYBRICKS_SERVICE_UUID = 'c5f50001-8280-46da-89f4-6d8051e4aeef';
const COMMAND_EVENT_UUID = 'c5f50002-8280-46da-89f4-6d8051e4aeef';
const HUB_CAPABILITIES_UUID = 'c5f50003-8280-46da-89f4-6d8051e4aeef';
const DEVICE_INFORMATION_SERVICE = 0x180a;

/** Commands written to the command characteristic. */
export const PybricksCommand = {
  STOP_USER_PROGRAM: 0,
  START_USER_PROGRAM: 1,
  WRITE_USER_PROGRAM_META: 3,
  WRITE_USER_RAM: 4,
} as const;

/** Events the hub notifies on the command characteristic. */
const EVENT_STATUS_REPORT = 0;
const EVENT_WRITE_STDOUT = 1;

/** Status flags of the hub. */
const STATUS_BATTERY_LOW_VOLTAGE_WARNING = 1 << 0;
const STATUS_BATTERY_LOW_VOLTAGE_SHUTDOWN = 1 << 1;
const STATUS_USER_PROGRAM_RUNNING = 1 << 6;

/** Feature flag that the hub runs programs in the multi-file MicroPython ABI v6 format. */
const FEATURE_MULTI_MPY_V6 = 1 << 1;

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

function sameBytes(a: Uint8Array | null, b: Uint8Array): boolean {
  return a !== null && a.length === b.length && a.every((byte, i) => byte === b[i]);
}

export class PybricksBleDriver implements HardwareTransportDriver {
  readonly kind = 'webble-pybricks';
  readonly reportsProgramEnd = true;
  private readonly events = new DriverEvents();
  private readonly stdout = new TextDecoder();
  private device: BleDevice | null = null;
  private command: BleCharacteristic | null = null;
  private capabilities: HubCapabilities | null = null;
  /** The program last written to the hub, which is still there to start again. */
  private written: Uint8Array | null = null;
  private sending = false;
  private running = false;
  /** The last reported battery level; null until the first status report. */
  private battery: BatteryLevel | null = null;

  constructor(private readonly bluetooth: () => BleApi | undefined = browserBluetooth) {}

  async connect(descriptor: TransportDescriptor): Promise<void> {
    const bluetooth = this.bluetooth();
    if (!bluetooth) throw new HardwareError('NOT_SUPPORTED');
    const service = descriptor.bleServiceUuids?.[0] ?? PYBRICKS_SERVICE_UUID;
    let device: BleDevice;
    try {
      device = await bluetooth.requestDevice({
        filters: [{ services: [service] }],
        optionalServices: [service, DEVICE_INFORMATION_SERVICE],
      });
    } catch (error) {
      // The user closed the browser's device chooser.
      if (error instanceof Error && error.name === 'NotFoundError') {
        throw new HardwareError('NO_DEVICE_SELECTED');
      }
      throw new HardwareError('COMMUNICATION', String(error));
    }
    const server = await device.gatt?.connect();
    if (!server) throw new HardwareError('COMMUNICATION', 'The device has no GATT server.');
    try {
      const pybricks = await server.getPrimaryService(service);
      const command = await pybricks.getCharacteristic(COMMAND_EVENT_UUID);
      // Firmware before 3.2 has no capabilities, and can't run programs in this format.
      const capabilities = parseHubCapabilities(
        await (await pybricks.getCharacteristic(HUB_CAPABILITIES_UUID)).readValue(),
      );
      if (!(capabilities.featureFlags & FEATURE_MULTI_MPY_V6)) {
        throw new HardwareError('CAPABILITIES');
      }
      command.addEventListener('characteristicvaluechanged', () => {
        if (command.value) this.onNotification(command.value);
      });
      await command.startNotifications();
      this.device = device;
      this.command = command;
      this.capabilities = capabilities;
    } catch (error) {
      server.disconnect();
      if (error instanceof HardwareError) throw error;
      throw new HardwareError('CAPABILITIES', String(error));
    }
    device.addEventListener('gattserverdisconnected', () => {
      if (this.device !== device) return;
      this.forget();
      this.events.emit({ kind: 'disconnected' });
    });
  }

  isConnected(): boolean {
    return this.command !== null && this.device?.gatt?.connected === true;
  }

  deviceName(): string | undefined {
    return this.device?.name || undefined;
  }

  async flashAndRun(payload: FlashPayload, onProgress?: (fraction: number) => void): Promise<void> {
    const { command, capabilities } = this;
    if (!command || !capabilities) throw new HardwareError('NOT_CONNECTED');
    if (this.sending) throw new HardwareError('BUSY');
    // Pybricks hubs only run bytecode.
    if (!payload.compiledBase64) throw new HardwareError('NOT_SUPPORTED', 'No compiled program.');
    const blob = encodeProgram(payloadBytes(payload));
    if (blob.length > capabilities.maxProgramSize) throw new HardwareError('PROGRAM_TOO_LARGE');

    this.sending = true;
    try {
      await this.write(command, new Uint8Array([PybricksCommand.STOP_USER_PROGRAM]));
      // A program that is already on the hub is just started again.
      if (!sameBytes(this.written, blob)) {
        this.written = null;
        await this.write(command, programMetaCommand(0));
        const chunkSize = capabilities.maxWriteSize - RAM_WRITE_HEADER_SIZE;
        for (let offset = 0; offset < blob.length; offset += chunkSize) {
          await this.write(
            command,
            writeRamCommand(offset, blob.subarray(offset, offset + chunkSize)),
          );
          onProgress?.(Math.min(1, (offset + chunkSize) / blob.length));
        }
        await this.write(command, programMetaCommand(blob.length));
        this.written = blob;
      }
      onProgress?.(1);
      await this.write(command, new Uint8Array([PybricksCommand.START_USER_PROGRAM]));
    } finally {
      this.sending = false;
    }
  }

  async interrupt(): Promise<void> {
    if (!this.command) throw new HardwareError('NOT_CONNECTED');
    try {
      await this.command.writeValueWithResponse(
        new Uint8Array([PybricksCommand.STOP_USER_PROGRAM]),
      );
    } catch (error) {
      throw new HardwareError('STOP_FAILED', String(error));
    }
  }

  batteryLevel(): BatteryLevel | undefined {
    return this.battery ?? undefined;
  }

  disconnect(): Promise<void> {
    const server = this.device?.gatt;
    this.forget();
    server?.disconnect();
    return Promise.resolve();
  }

  onEvent(listener: DriverEventListener): () => void {
    return this.events.subscribe(listener);
  }

  private async write(command: BleCharacteristic, data: Uint8Array<ArrayBuffer>): Promise<void> {
    try {
      await command.writeValueWithResponse(data);
    } catch (error) {
      throw new HardwareError('COMMUNICATION', String(error));
    }
  }

  private onNotification(view: DataView): void {
    if (view.byteLength === 0) return;
    switch (view.getUint8(0)) {
      case EVENT_STATUS_REPORT: {
        if (view.byteLength < 5) return;
        const flags = view.getUint32(1, true);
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
      case EVENT_WRITE_STDOUT: {
        const bytes = new Uint8Array(view.buffer, view.byteOffset + 1, view.byteLength - 1);
        this.events.emit({ kind: 'output', text: this.stdout.decode(bytes, { stream: true }) });
      }
    }
  }

  private forget(): void {
    this.device = null;
    this.command = null;
    this.capabilities = null;
    this.written = null;
    this.running = false;
    this.battery = null;
  }
}
