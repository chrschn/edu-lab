/** The part of Web Serial that the drivers use, which TypeScript's DOM typings lack. */

/** Where a port is: its USB IDs, or the Bluetooth service of an RFCOMM port. */
export interface SerialPortInfo {
  usbVendorId?: number;
  usbProductId?: number;
  bluetoothServiceClassId?: number | string;
}

export interface SerialPortLike {
  readonly readable: ReadableStream<Uint8Array> | null;
  readonly writable: WritableStream<Uint8Array> | null;
  open(options: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
  /** Sets the control lines, e.g. to reset an Arduino board. */
  setSignals(signals: { dataTerminalReady?: boolean; requestToSend?: boolean }): Promise<void>;
  getInfo?(): SerialPortInfo;
}

/** Selects USB ports by their IDs, or Bluetooth ports by their RFCOMM service. */
export type SerialPortFilter =
  | { usbVendorId: number; usbProductId?: number }
  | { bluetoothServiceClassId: number | string };

export interface SerialRequestOptions {
  filters?: SerialPortFilter[];
  /** Custom RFCOMM services, which the browser offers only when they are listed here. */
  allowedBluetoothServiceClassIds?: Array<number | string>;
}

export interface SerialApi {
  requestPort(options?: SerialRequestOptions): Promise<SerialPortLike>;
  /** The ports the user already allowed the lab to open. */
  getPorts?(): Promise<SerialPortLike[]>;
  addEventListener(type: 'disconnect', listener: (event: Event) => void): void;
  removeEventListener(type: 'disconnect', listener: (event: Event) => void): void;
}

function isSerialApi(value: unknown): value is SerialApi {
  return (
    typeof value === 'object' &&
    value !== null &&
    'requestPort' in value &&
    typeof value.requestPort === 'function'
  );
}

/** The browser's Web Serial, if it has it. */
export function browserSerial(): SerialApi | undefined {
  const nav: object = typeof navigator !== 'undefined' ? navigator : {};
  const serial = 'serial' in nav ? nav.serial : undefined;
  return isSerialApi(serial) ? serial : undefined;
}
