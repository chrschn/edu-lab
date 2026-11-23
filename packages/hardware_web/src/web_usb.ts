/** The part of WebUSB that the drivers use, which TypeScript's DOM typings lack. */

export interface UsbEndpoint {
  readonly endpointNumber: number;
  readonly direction: 'in' | 'out';
}

export interface UsbAlternateInterface {
  readonly interfaceClass: number;
  readonly endpoints: readonly UsbEndpoint[];
}

export interface UsbInterface {
  readonly interfaceNumber: number;
  readonly alternates: readonly UsbAlternateInterface[];
}

export interface UsbConfiguration {
  readonly configurationValue: number;
  readonly interfaces: readonly UsbInterface[];
}

export interface UsbControlSetup {
  requestType: 'standard' | 'class' | 'vendor';
  recipient: 'device' | 'interface' | 'endpoint' | 'other';
  request: number;
  value: number;
  index: number;
}

export interface UsbInResult {
  readonly data?: DataView;
}

export interface UsbDevice {
  readonly vendorId: number;
  readonly productId: number;
  readonly serialNumber?: string | null;
  readonly opened: boolean;
  readonly configurations: readonly UsbConfiguration[];
  open(): Promise<void>;
  close(): Promise<void>;
  selectConfiguration(configurationValue: number): Promise<void>;
  claimInterface(interfaceNumber: number): Promise<void>;
  controlTransferOut(setup: UsbControlSetup, data: BufferSource): Promise<unknown>;
  controlTransferIn(setup: UsbControlSetup, length: number): Promise<UsbInResult>;
  transferOut(endpointNumber: number, data: BufferSource): Promise<unknown>;
  transferIn(endpointNumber: number, length: number): Promise<UsbInResult>;
}

export interface UsbDeviceFilter {
  vendorId: number;
  productId?: number;
}

export interface UsbConnectionEvent {
  readonly device: UsbDevice;
}

export type UsbConnectionListener = (event: UsbConnectionEvent) => void;

export interface UsbApi {
  /** The plugged in devices that the user already granted access to. */
  getDevices(): Promise<UsbDevice[]>;
  requestDevice(options: { filters: UsbDeviceFilter[] }): Promise<UsbDevice>;
  addEventListener(type: 'connect' | 'disconnect', listener: UsbConnectionListener): void;
  removeEventListener(type: 'connect' | 'disconnect', listener: UsbConnectionListener): void;
}

function isUsbApi(value: unknown): value is UsbApi {
  return (
    typeof value === 'object' &&
    value !== null &&
    'requestDevice' in value &&
    typeof value.requestDevice === 'function'
  );
}

/** The browser's WebUSB, if it has it. */
export function browserUsb(): UsbApi | undefined {
  const nav: object = typeof navigator !== 'undefined' ? navigator : {};
  const usb = 'usb' in nav ? nav.usb : undefined;
  return isUsbApi(usb) ? usb : undefined;
}
