/** The part of WebHID that the drivers use, which TypeScript's DOM typings lack. */

export interface HidCollection {
  readonly usagePage?: number;
  readonly usage?: number;
}

export interface HidInputReportEvent {
  readonly data: DataView;
}

export type HidInputReportListener = (event: HidInputReportEvent) => void;

export interface HidDevice {
  readonly vendorId: number;
  readonly productId: number;
  readonly opened: boolean;
  readonly collections: readonly HidCollection[];
  open(): Promise<void>;
  close(): Promise<void>;
  sendReport(reportId: number, data: BufferSource): Promise<void>;
  addEventListener(type: 'inputreport', listener: HidInputReportListener): void;
  removeEventListener(type: 'inputreport', listener: HidInputReportListener): void;
}

export interface HidDeviceFilter {
  vendorId: number;
  productId?: number;
  usagePage: number;
  usage: number;
}

export interface HidConnectionEvent {
  readonly device: HidDevice;
}

export type HidConnectionListener = (event: HidConnectionEvent) => void;

export interface HidApi {
  /** The plugged in devices that the user already granted access to. */
  getDevices(): Promise<HidDevice[]>;
  /** The HID interfaces of the device the user selects; none if they select no device. */
  requestDevice(options: { filters: HidDeviceFilter[] }): Promise<HidDevice[]>;
  addEventListener(type: 'connect' | 'disconnect', listener: HidConnectionListener): void;
  removeEventListener(type: 'connect' | 'disconnect', listener: HidConnectionListener): void;
}

function isHidApi(value: unknown): value is HidApi {
  return (
    typeof value === 'object' &&
    value !== null &&
    'requestDevice' in value &&
    typeof value.requestDevice === 'function'
  );
}

/** The browser's WebHID, if it has it. */
export function browserHid(): HidApi | undefined {
  const nav: object = typeof navigator !== 'undefined' ? navigator : {};
  const hid = 'hid' in nav ? nav.hid : undefined;
  return isHidApi(hid) ? hid : undefined;
}
