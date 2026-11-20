import type { TransportDescriptor } from '@edulab/protocol';
import { beforeEach, describe, expect, it } from 'vitest';
import type {
  BleApi,
  BleCharacteristic,
  BleDevice,
  BleGattServer,
  BleService,
  DriverEvent,
  FlashPayload,
} from '../index.js';
import {
  HardwareError,
  PYBRICKS_SERVICE_UUID,
  PybricksBleDriver,
  batteryLevel,
  encodeProgram,
  parseHubCapabilities,
  programMetaCommand,
  writeRamCommand,
} from '../index.js';

const TRANSPORT: TransportDescriptor = {
  kind: 'webble-pybricks',
  labelI18nKey: 'TRANSPORT_WEBBLE_PYBRICKS',
  bleServiceUuids: [PYBRICKS_SERVICE_UUID],
};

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

/** A Pybricks hub that records the commands written to it. */
class FakeHub implements BleApi, BleDevice, BleGattServer, BleService, BleCharacteristic {
  readonly name = 'Pybricks Hub';
  readonly gatt: BleGattServer = this;
  connected = false;
  value: DataView | null = null;
  readonly writes: number[][] = [];
  capabilities = capabilities(20, 0b10, 1000);
  /** Thrown when the browser's device chooser is closed. */
  requestError: Error | null = null;
  private notify: (() => void) | null = null;
  private onDisconnected: (() => void) | null = null;

  requestDevice(): Promise<BleDevice> {
    return this.requestError ? Promise.reject(this.requestError) : Promise.resolve(this);
  }
  addEventListener(type: string, listener: () => void): void {
    if (type === 'characteristicvaluechanged') this.notify = listener;
    else this.onDisconnected = listener;
  }
  connect(): Promise<BleGattServer> {
    this.connected = true;
    return Promise.resolve(this);
  }
  disconnect(): void {
    this.connected = false;
  }
  getPrimaryService(): Promise<BleService> {
    return Promise.resolve(this);
  }
  getCharacteristic(uuid: string): Promise<BleCharacteristic> {
    // The capabilities characteristic only answers `readValue`.
    return uuid.startsWith('c5f50003') || uuid.startsWith('c5f50002')
      ? Promise.resolve(this)
      : Promise.reject(new Error(uuid));
  }
  readValue(): Promise<DataView> {
    return Promise.resolve(this.capabilities);
  }
  writeValueWithResponse(value: BufferSource): Promise<void> {
    this.writes.push([...new Uint8Array(ArrayBuffer.isView(value) ? value.buffer : value)]);
    return Promise.resolve();
  }
  startNotifications(): Promise<unknown> {
    return Promise.resolve(this);
  }

  /** Sends an event of the Pybricks protocol. */
  emit(bytes: number[]): void {
    this.value = new DataView(new Uint8Array(bytes).buffer);
    this.notify?.();
  }
  loseConnection(): void {
    this.connected = false;
    this.onDisconnected?.();
  }
}

function payload(mpy: number[]): FlashPayload {
  return {
    programName: 'NEPOprog',
    compiledBase64: btoa(String.fromCharCode(...mpy)),
    binaryExtension: 'mpy',
  };
}

let hub: FakeHub;
let driver: PybricksBleDriver;
let events: DriverEvent[];

beforeEach(() => {
  hub = new FakeHub();
  driver = new PybricksBleDriver(() => hub);
  events = [];
  driver.onEvent((event) => events.push(event));
});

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
  });
});

describe('PybricksBleDriver', () => {
  it('connects, writes the program in chunks and starts it', async () => {
    await driver.connect(TRANSPORT);
    expect(driver.isConnected()).toBe(true);
    expect(driver.deviceName()).toBe('Pybricks Hub');

    const mpy = Array.from({ length: 30 }, (_, i) => i);
    const progress: number[] = [];
    await driver.flashAndRun(payload(mpy), (fraction) => progress.push(fraction));

    const blob = [...encodeProgram(new Uint8Array(mpy))];
    // Chunks are the write size (20) minus the command and offset.
    expect(hub.writes).toEqual([
      [0],
      [...programMetaCommand(0)],
      [...writeRamCommand(0, new Uint8Array(blob.slice(0, 15)))],
      [...writeRamCommand(15, new Uint8Array(blob.slice(15, 30)))],
      [...writeRamCommand(30, new Uint8Array(blob.slice(30)))],
      [...programMetaCommand(blob.length)],
      [1],
    ]);
    expect(progress.at(-1)).toBe(1);
  });

  it('starts an unchanged program again without writing it', async () => {
    await driver.connect(TRANSPORT);
    await driver.flashAndRun(payload([1, 2, 3]));
    hub.writes.length = 0;
    await driver.flashAndRun(payload([1, 2, 3]));
    expect(hub.writes).toEqual([[0], [1]]);
  });

  it('stops the program', async () => {
    await driver.connect(TRANSPORT);
    await driver.interrupt();
    expect(hub.writes).toEqual([[0]]);
  });

  it('reports whether the program runs, what it prints and a lost connection', async () => {
    await driver.connect(TRANSPORT);
    hub.emit([0, 1 << 6, 0, 0, 0]);
    hub.emit([0, 1 << 6, 0, 0, 0]);
    hub.emit([1, ...new TextEncoder().encode('Hi\n')]);
    hub.emit([0, 0, 0, 0, 0]);
    hub.loseConnection();
    expect(events).toEqual([
      { kind: 'battery', level: 'ok' },
      { kind: 'running', running: true },
      { kind: 'output', text: 'Hi\n' },
      { kind: 'running', running: false },
      { kind: 'disconnected' },
    ]);
    expect(driver.isConnected()).toBe(false);
  });

  it('reports the battery level when it changes', async () => {
    await driver.connect(TRANSPORT);
    hub.emit([0, 0, 0, 0, 0]);
    hub.emit([0, 1, 0, 0, 0]);
    hub.emit([0, 1, 0, 0, 0]);
    hub.emit([0, 3, 0, 0, 0]);
    expect(driver.batteryLevel()).toBe('critical');
    expect(events).toEqual([
      { kind: 'battery', level: 'ok' },
      { kind: 'battery', level: 'low' },
      { kind: 'battery', level: 'critical' },
    ]);
  });

  it('refuses programs that are too large, firmware without the format, and no device', async () => {
    hub.capabilities = capabilities(20, 0b10, 16);
    await driver.connect(TRANSPORT);
    await expect(driver.flashAndRun(payload([1, 2, 3, 4]))).rejects.toMatchObject({
      code: 'PROGRAM_TOO_LARGE',
    });

    hub.capabilities = capabilities(20, 0, 1000);
    await expect(new PybricksBleDriver(() => hub).connect(TRANSPORT)).rejects.toMatchObject({
      code: 'CAPABILITIES',
    });

    hub.requestError = Object.assign(new Error('cancelled'), { name: 'NotFoundError' });
    await expect(new PybricksBleDriver(() => hub).connect(TRANSPORT)).rejects.toMatchObject({
      code: 'NO_DEVICE_SELECTED',
    });
    await expect(new PybricksBleDriver(() => undefined).connect(TRANSPORT)).rejects.toEqual(
      new HardwareError('NOT_SUPPORTED'),
    );
  });
});
