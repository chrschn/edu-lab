/** The part of Web Serial that the drivers use, which TypeScript's DOM typings lack. */

export interface SerialPortLike {
  readonly readable: ReadableStream<Uint8Array> | null;
  readonly writable: WritableStream<Uint8Array> | null;
  open(options: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
  /** Sets the control lines, e.g. to reset an Arduino board. */
  setSignals(signals: { dataTerminalReady?: boolean; requestToSend?: boolean }): Promise<void>;
}

export interface SerialRequestOptions {
  filters?: Array<{ usbVendorId: number; usbProductId?: number }>;
}

export interface SerialApi {
  requestPort(options?: SerialRequestOptions): Promise<SerialPortLike>;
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
