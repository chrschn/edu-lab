/**
 * Flashes programs onto boards with DAPLink firmware over WebUSB, e.g. the Calliope mini 1.x and
 * 3 and the micro:bits.
 */
import type { TransportDescriptor } from '@edulab/protocol';
import { flashHex } from '../daplink_protocol.js';
import { findDapLinkInterface, withDapLink } from '../daplink_usb_transport.js';
import type { DapLinkInterface } from '../daplink_usb_transport.js';
import { DriverEvents, HardwareError, payloadBytes } from '../transport.js';
import type { DriverEventListener, FlashPayload, HardwareTransportDriver } from '../transport.js';
import { browserUsb } from '../web_usb.js';
import type { UsbApi, UsbConnectionEvent, UsbDevice, UsbDeviceFilter } from '../web_usb.js';

/** How long a board may be gone, in ms: flashing can make it reconnect. */
const RECONNECT_TIME_MS = 5000;

function matches(device: UsbDevice, filters: readonly UsbDeviceFilter[]): boolean {
  return filters.some(
    ({ vendorId, productId }) =>
      device.vendorId === vendorId && (productId === undefined || device.productId === productId),
  );
}

export class DapLinkDriver implements HardwareTransportDriver {
  readonly kind = 'webusb-daplink';
  readonly reportsProgramEnd = false;
  private readonly events = new DriverEvents();
  private api: UsbApi | null = null;
  private device: UsbDevice | null = null;
  private flashing = false;
  private lostTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly usb: () => UsbApi | undefined = browserUsb) {}

  async connect(descriptor: TransportDescriptor): Promise<void> {
    const usb = this.usb();
    if (!usb) throw new HardwareError('NOT_SUPPORTED');
    const device = await this.selectDevice(usb, descriptor.usbFilters ?? []);
    dapLinkOf(device);
    this.device = device;
    this.api = usb;
    usb.addEventListener('disconnect', this.onUnplugged);
    usb.addEventListener('connect', this.onPlugged);
  }

  isConnected(): boolean {
    return this.device !== null;
  }

  /** Undefined, since the boards are all called "DAPLink CMSIS-DAP". */
  deviceName(): string | undefined {
    return undefined;
  }

  async flashAndRun(payload: FlashPayload, onProgress?: (fraction: number) => void): Promise<void> {
    if (!this.device) throw new HardwareError('NOT_CONNECTED');
    if (this.flashing) throw new HardwareError('BUSY');
    this.flashing = true;
    try {
      const { device } = this;
      await withDapLink(device, dapLinkOf(device), (exchange) =>
        flashHex(exchange, payloadBytes(payload), onProgress),
      );
    } finally {
      this.flashing = false;
    }
  }

  async disconnect(): Promise<void> {
    const device = this.device;
    this.forget();
    // Open only while flashing, which closing it ends.
    if (device?.opened) await device.close();
  }

  onEvent(listener: DriverEventListener): () => void {
    return this.events.subscribe(listener);
  }

  /** The board the user granted access to before, else the one they select now. */
  private async selectDevice(usb: UsbApi, filters: UsbDeviceFilter[]): Promise<UsbDevice> {
    try {
      const granted = (await usb.getDevices()).filter((device) => matches(device, filters));
      // With several boards only the user knows which one is meant.
      if (granted.length === 1) return granted[0];
      return await usb.requestDevice({ filters });
    } catch (error) {
      // The user closed the browser's device chooser.
      if (error instanceof Error && error.name === 'NotFoundError') {
        throw new HardwareError('NO_DEVICE_SELECTED');
      }
      throw new HardwareError('COMMUNICATION', String(error));
    }
  }

  private readonly onUnplugged = ({ device }: UsbConnectionEvent): void => {
    if (device !== this.device) return;
    clearTimeout(this.lostTimer);
    this.lostTimer = setTimeout(() => {
      this.forget();
      this.events.emit({ kind: 'disconnected' });
    }, RECONNECT_TIME_MS);
  };

  private readonly onPlugged = ({ device }: UsbConnectionEvent): void => {
    if (!this.device || !device.serialNumber) return;
    if (device.serialNumber !== this.device.serialNumber) return;
    clearTimeout(this.lostTimer);
    this.device = device;
  };

  private forget(): void {
    clearTimeout(this.lostTimer);
    this.api?.removeEventListener('disconnect', this.onUnplugged);
    this.api?.removeEventListener('connect', this.onPlugged);
    this.api = null;
    this.device = null;
  }
}

/** The board's DAPLink interface, which firmware before 0247 lacks. */
function dapLinkOf(device: UsbDevice): DapLinkInterface {
  const dapLink = findDapLinkInterface(device);
  if (!dapLink) throw new HardwareError('INTERFACE_OUTDATED');
  return dapLink;
}
