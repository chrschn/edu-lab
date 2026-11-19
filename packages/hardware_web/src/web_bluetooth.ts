/** The part of Web Bluetooth that the drivers use, which TypeScript's DOM typings lack. */

export interface BleCharacteristic {
  readonly value?: DataView | null;
  readValue(): Promise<DataView>;
  writeValueWithResponse(value: BufferSource): Promise<void>;
  startNotifications(): Promise<unknown>;
  addEventListener(type: 'characteristicvaluechanged', listener: () => void): void;
}

export interface BleService {
  getCharacteristic(uuid: string): Promise<BleCharacteristic>;
}

export interface BleGattServer {
  readonly connected: boolean;
  connect(): Promise<BleGattServer>;
  disconnect(): void;
  getPrimaryService(uuid: string): Promise<BleService>;
}

export interface BleDevice {
  readonly name?: string;
  readonly gatt?: BleGattServer;
  addEventListener(type: 'gattserverdisconnected', listener: () => void): void;
}

export interface BleRequestOptions {
  filters: Array<{ services: string[] }>;
  optionalServices?: Array<string | number>;
}

export interface BleApi {
  requestDevice(options: BleRequestOptions): Promise<BleDevice>;
}

function isBleApi(value: unknown): value is BleApi {
  return (
    typeof value === 'object' &&
    value !== null &&
    'requestDevice' in value &&
    typeof value.requestDevice === 'function'
  );
}

/** The browser's Web Bluetooth, if it has it. */
export function browserBluetooth(): BleApi | undefined {
  const nav: object = typeof navigator !== 'undefined' ? navigator : {};
  const bluetooth = 'bluetooth' in nav ? nav.bluetooth : undefined;
  return isBleApi(bluetooth) ? bluetooth : undefined;
}
