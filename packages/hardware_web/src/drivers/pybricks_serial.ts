/**
 * Runs programs on hubs with Pybricks firmware over a serial port: the EV3 with firmware 4.1 or
 * later, by USB cable or as a paired Bluetooth device (RFCOMM).
 */
import type { TransportDescriptor } from '@edulab/protocol';
import { FrameDecoder, encodeFrame } from '../pybricks_cobs.js';
import type { PybricksFrame } from '../pybricks_cobs.js';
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
  ConnectOptions,
  DriverEventListener,
  FlashPayload,
  HardwareTransportDriver,
} from '../transport.js';
import { browserSerial } from '../web_serial.js';
import type { SerialApi, SerialPortFilter, SerialPortInfo, SerialPortLike } from '../web_serial.js';

/** Messages to the hub, by their type. */
const OUT_SUBSCRIBE = 1;
const OUT_COMMAND = 2;
const OUT_READ = 3;
/** Messages from the hub, by their type. */
const IN_RESPONSE = 1;
const IN_EVENT = 2;
const IN_READ_REPLY = 3;

/** Which characteristics a read request asks for: standard GATT ones or Pybricks ones. */
const SERVICE_GATT = 1;
const SERVICE_PYBRICKS = 2;
const DEVICE_NAME = 0x2a00;
const HUB_CAPABILITIES = 0x0003;

/** How long the hub may take to answer, in ms. */
const ANSWER_TIMEOUT_MS = 5000;

/** A request waiting for the hub's answer. */
interface Pending {
  /** The tag of a command, or the service and characteristic of a read. */
  key: number;
  resolve: (payload: Uint8Array) => void;
  reject: (error: HardwareError) => void;
  timer: ReturnType<typeof setTimeout>;
}

/** Whether the port is one that the filters select. */
function matches(info: SerialPortInfo, filters: SerialPortFilter[]): boolean {
  return filters.some((filter) =>
    'bluetoothServiceClassId' in filter
      ? info.bluetoothServiceClassId === filter.bluetoothServiceClassId
      : info.usbVendorId === filter.usbVendorId &&
        (filter.usbProductId === undefined || info.usbProductId === filter.usbProductId),
  );
}

export class PybricksSerialDriver implements HardwareTransportDriver {
  readonly kind = 'webserial-pybricks';
  readonly reportsProgramEnd = true;
  private readonly events = new DriverEvents();
  private readonly runner = new PybricksProgramRunner(this.events);
  private api: SerialApi | null = null;
  private port: SerialPortLike | null = null;
  private writer: WritableStreamDefaultWriter<Uint8Array> | null = null;
  private reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  private capabilities: HubCapabilities | null = null;
  private name: string | undefined;
  /** The hub answers one command and one read at a time. */
  private command: Pending | null = null;
  private read: Pending | null = null;
  /** Requests wait here for the one before them. */
  private queue: Promise<unknown> = Promise.resolve();
  private tag = 0;

  constructor(private readonly serial: () => SerialApi | undefined = browserSerial) {}

  async connect(descriptor: TransportDescriptor, options?: ConnectOptions): Promise<void> {
    const serial = this.serial();
    if (!serial) throw new HardwareError('NOT_SUPPORTED');
    const port = await this.choosePort(serial, descriptor, options?.askUser ?? false);
    try {
      await port.open({ baudRate: descriptor.baudRate ?? 115200 });
    } catch (error) {
      // Browsers don't tell whether the port is in use or the user may not open it.
      throw new HardwareError('PORT_OPEN_FAILED', String(error));
    }
    const { readable, writable } = port;
    if (!readable || !writable) {
      await port.close().catch(() => undefined);
      throw new HardwareError('COMMUNICATION', 'The port has no streams.');
    }
    this.api = serial;
    this.port = port;
    this.writer = writable.getWriter();
    this.reader = readable.getReader();
    void this.readLoop(this.reader);
    serial.addEventListener('disconnect', this.onDisconnected);
    try {
      // Over USB, the hub talks only to a host that set DTR; Bluetooth ports have no such line.
      await port.setSignals({ dataTerminalReady: true }).catch(() => undefined);
      // A lone delimiter ends whatever another program may have left half sent.
      await this.writeBytes(new Uint8Array([0x02]));
      // The hub drops a Bluetooth connection that doesn't speak Pybricks within 5 s.
      this.name = new TextDecoder().decode(
        await this.readCharacteristic(SERVICE_GATT, DEVICE_NAME),
      );
      const value = await this.readCharacteristic(SERVICE_PYBRICKS, HUB_CAPABILITIES);
      if (value.length < 10) throw new HardwareError('CAPABILITIES');
      const capabilities = parseHubCapabilities(
        new DataView(value.buffer, value.byteOffset, value.byteLength),
      );
      if (!(capabilities.featureFlags & FEATURE_MULTI_MPY_V6)) {
        throw new HardwareError('CAPABILITIES');
      }
      this.capabilities = capabilities;
      await this.writeBytes(encodeFrame(OUT_SUBSCRIBE, new Uint8Array([1])));
    } catch (error) {
      await this.disconnect();
      throw error;
    }
  }

  isConnected(): boolean {
    return this.capabilities !== null;
  }

  deviceName(): string | undefined {
    return this.name || undefined;
  }

  async flashAndRun(payload: FlashPayload, onProgress?: (fraction: number) => void): Promise<void> {
    const { capabilities } = this;
    if (!capabilities) throw new HardwareError('NOT_CONNECTED');
    await this.runner.run((data) => this.sendCommand(data), capabilities, payload, onProgress);
  }

  async interrupt(): Promise<void> {
    if (!this.capabilities) throw new HardwareError('NOT_CONNECTED');
    try {
      await this.sendCommand(new Uint8Array([PybricksCommand.STOP_USER_PROGRAM]));
    } catch (error) {
      throw new HardwareError('STOP_FAILED', String(error));
    }
  }

  batteryLevel(): BatteryLevel | undefined {
    return this.runner.batteryLevel();
  }

  async disconnect(): Promise<void> {
    const { port, reader, writer } = this;
    this.forget();
    // Without these locks released, the port can't be closed, and so not be opened again.
    await reader?.cancel().catch(() => undefined);
    reader?.releaseLock();
    writer?.releaseLock();
    // Closing fails if the device is gone.
    await port?.close().catch(() => undefined);
  }

  onEvent(listener: DriverEventListener): () => void {
    return this.events.subscribe(listener);
  }

  /** A port the user allowed before, if it is the only one; otherwise the one the user picks. */
  private async choosePort(
    serial: SerialApi,
    descriptor: TransportDescriptor,
    askUser: boolean,
  ): Promise<SerialPortLike> {
    const services = descriptor.bluetoothServiceClassIds ?? [];
    const filters: SerialPortFilter[] = [
      ...(descriptor.usbFilters ?? []).map((f) => ({
        usbVendorId: f.vendorId,
        ...(f.productId === undefined ? {} : { usbProductId: f.productId }),
      })),
      ...services.map((id) => ({ bluetoothServiceClassId: id })),
    ];
    if (!askUser && serial.getPorts) {
      const granted = (await serial.getPorts()).filter((port) =>
        matches(port.getInfo?.() ?? {}, filters),
      );
      if (granted.length === 1 && granted[0]) return granted[0];
    }
    try {
      return await serial.requestPort({
        filters,
        ...(services.length > 0 ? { allowedBluetoothServiceClassIds: services } : {}),
      });
    } catch (error) {
      // The user closed the browser's port chooser.
      if (error instanceof Error && error.name === 'NotFoundError') {
        throw new HardwareError('NO_DEVICE_SELECTED');
      }
      throw new HardwareError('COMMUNICATION', String(error));
    }
  }

  /** Sends a command and waits until the hub accepted it. */
  private async sendCommand(command: Uint8Array): Promise<void> {
    const response = await this.request('command', (tag) => {
      const payload = new Uint8Array(1 + command.length);
      payload[0] = tag;
      payload.set(command, 1);
      return { key: tag, frame: encodeFrame(OUT_COMMAND, payload) };
    });
    const status =
      response.length >= 5
        ? new DataView(response.buffer, response.byteOffset + 1, 4).getUint32(0, true)
        : 0;
    if (status !== 0) {
      throw new HardwareError('COMMUNICATION', `The hub refused the command (error ${status}).`);
    }
  }

  /** The value of a characteristic of the hub. */
  private async readCharacteristic(service: number, id: number): Promise<Uint8Array> {
    const reply = await this.request('read', () => ({
      key: (service << 16) | id,
      frame: encodeFrame(OUT_READ, new Uint8Array([service, id & 0xff, id >> 8])),
    }));
    return reply.subarray(3);
  }

  /** Sends a request after the ones before it and resolves with the hub's answer. */
  private request(
    kind: 'command' | 'read',
    build: (tag: number) => { key: number; frame: Uint8Array },
  ): Promise<Uint8Array> {
    const result = this.queue.then(
      () =>
        new Promise<Uint8Array>((resolve, reject) => {
          this.tag = (this.tag + 1) & 0xff;
          const { key, frame } = build(this.tag);
          const timer = setTimeout(() => {
            this[kind] = null;
            reject(new HardwareError('COMMUNICATION', 'The hub did not answer.'));
          }, ANSWER_TIMEOUT_MS);
          this[kind] = { key, resolve, reject, timer };
          this.writeBytes(frame).catch((error: unknown) => {
            clearTimeout(timer);
            this[kind] = null;
            reject(error instanceof HardwareError ? error : new HardwareError('COMMUNICATION'));
          });
        }),
    );
    // A failed request doesn't hold up the next one.
    this.queue = result.catch(() => undefined);
    return result;
  }

  private async writeBytes(bytes: Uint8Array): Promise<void> {
    if (!this.writer) throw new HardwareError('NOT_CONNECTED');
    try {
      await this.writer.write(bytes);
    } catch (error) {
      throw new HardwareError('COMMUNICATION', String(error));
    }
  }

  private async readLoop(reader: ReadableStreamDefaultReader<Uint8Array>): Promise<void> {
    const decoder = new FrameDecoder();
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        for (const frame of decoder.push(value)) this.onFrame(frame);
      }
    } catch {
      // Reading fails when the device is unplugged or the Bluetooth link is lost.
    }
    if (this.port) this.lost();
  }

  private onFrame({ type, payload }: PybricksFrame): void {
    switch (type) {
      case IN_EVENT:
        this.runner.handleEvent(payload);
        return;
      case IN_RESPONSE:
        this.settle('command', payload[0], payload);
        return;
      case IN_READ_REPLY: {
        if (payload.length < 3) return;
        const id = (payload[1] ?? 0) | ((payload[2] ?? 0) << 8);
        this.settle('read', ((payload[0] ?? 0) << 16) | id, payload);
      }
    }
  }

  /** Resolves the pending request if the answer is for it; a late answer is dropped. */
  private settle(kind: 'command' | 'read', key: number | undefined, payload: Uint8Array): void {
    const pending = this[kind];
    if (!pending || pending.key !== key) return;
    clearTimeout(pending.timer);
    this[kind] = null;
    pending.resolve(payload);
  }

  private readonly onDisconnected = (event: Event): void => {
    if (this.port && Object.is(event.target, this.port)) this.lost();
  };

  private lost(): void {
    void this.disconnect();
    this.events.emit({ kind: 'disconnected' });
  }

  private forget(): void {
    this.api?.removeEventListener('disconnect', this.onDisconnected);
    for (const pending of [this.command, this.read]) {
      if (!pending) continue;
      clearTimeout(pending.timer);
      pending.reject(new HardwareError('NOT_CONNECTED'));
    }
    this.api = null;
    this.port = null;
    this.writer = null;
    this.reader = null;
    this.capabilities = null;
    this.command = null;
    this.read = null;
    this.name = undefined;
    this.runner.reset();
  }
}
