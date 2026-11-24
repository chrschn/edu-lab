/** Flashes programs onto boards with DAPLink firmware over WebUSB, e.g. the micro:bits. */
import { findDapLinkInterface, withDapLinkUsb } from '../daplink_usb_transport.js';
import type { DapLinkInterface } from '../daplink_usb_transport.js';
import type { PacketChannel } from '../daplink_protocol.js';
import { HardwareError } from '../transport.js';
import { browserUsb } from '../web_usb.js';
import type { UsbApi, UsbDevice } from '../web_usb.js';
import { DapLinkDriver } from './daplink.js';
import type { BoardFilter } from './daplink.js';

export class DapLinkUsbDriver extends DapLinkDriver<UsbDevice, UsbApi> {
  readonly kind = 'webusb-daplink';

  constructor(usb: () => UsbApi | undefined = browserUsb) {
    super(usb);
  }

  protected async requestDevice(
    usb: UsbApi,
    filters: BoardFilter[],
  ): Promise<UsbDevice | undefined> {
    try {
      return await usb.requestDevice({ filters });
    } catch (error) {
      // The user closed the browser's device chooser.
      if (error instanceof Error && error.name === 'NotFoundError') return undefined;
      throw error;
    }
  }

  protected checkFirmware(device: UsbDevice): void {
    dapLinkOf(device);
  }

  protected isSameBoard(lost: UsbDevice, plugged: UsbDevice): boolean {
    return Boolean(plugged.serialNumber) && plugged.serialNumber === lost.serialNumber;
  }

  protected withBoard(
    device: UsbDevice,
    use: (channel: PacketChannel) => Promise<void>,
  ): Promise<void> {
    return withDapLinkUsb(device, dapLinkOf(device), use);
  }
}

/** The board's DAPLink interface, which firmware before 0247 lacks. */
function dapLinkOf(device: UsbDevice): DapLinkInterface {
  const dapLink = findDapLinkInterface(device);
  if (!dapLink) throw new HardwareError('INTERFACE_OUTDATED');
  return dapLink;
}
