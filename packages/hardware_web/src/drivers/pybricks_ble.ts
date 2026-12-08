/**
 * Runs programs on hubs with Pybricks firmware (3.2 or later) over Bluetooth.
 */
import type { TransportDescriptor } from '@edulab/protocol';
import {
  FEATURE_MULTI_MPY_V6,
  PybricksCommand,
  PybricksProgramRunner,
  parseHubCapabilities,
} from '../pybricks_protocol.js';
import type { HubCapabilities } from '../pybricks_protocol.js';
import { DriverEvents, HardwareError } from '../transport.js';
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

export class PybricksBleDriver implements HardwareTransportDriver {
  readonly kind = 'webble-pybricks';
  readonly reportsProgramEnd = true;
  private readonly events = new DriverEvents();
  private readonly runner = new PybricksProgramRunner(this.events);
  private device: BleDevice | null = null;
  private command: BleCharacteristic | null = null;
  private capabilities: HubCapabilities | null = null;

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
        const value = command.value;
        if (value) {
          this.runner.handleEvent(new Uint8Array(value.buffer, value.byteOffset, value.byteLength));
        }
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
    await this.runner.run((data) => this.write(command, data), capabilities, payload, onProgress);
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
    return this.runner.batteryLevel();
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

  private forget(): void {
    this.device = null;
    this.command = null;
    this.capabilities = null;
    this.runner.reset();
  }
}
