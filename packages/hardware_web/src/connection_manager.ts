/** Picks how a program reaches the robot and creates the browser drivers. */
import type { TransportDescriptor, TransportKind } from '@edulab/protocol';
import type { BrowserCapabilities } from './capabilities.js';
import {
  detectBrowserHardwareCapabilities,
  isTransportSupportedInBrowser,
} from './capabilities.js';
import { DapLinkHidDriver } from './drivers/daplink_hid.js';
import { DapLinkUsbDriver } from './drivers/daplink_usb.js';
import { MicroPythonReplSerialDriver } from './drivers/micropython_repl_serial.js';
import { PybricksBleDriver } from './drivers/pybricks_ble.js';
import { PybricksSerialDriver } from './drivers/pybricks_serial.js';
import { ProgbobSerialDriver } from './drivers/progbob_serial.js';
import { Stk500SerialDriver } from './drivers/stk500_serial.js';
import type { FlashPayload, HardwareTransportDriver } from './transport.js';
import { payloadBytes } from './transport.js';

/** Creates a driver of one transport kind. */
export type DriverFactory = () => HardwareTransportDriver;

interface DriverEntry {
  create: DriverFactory;
  /** Whether the driver works with the robot's transport; with every one if unset. */
  accepts?: (transport: TransportDescriptor) => boolean;
}

/** The USB vendor of boards with DAPLink. */
const DAPLINK_VENDOR = 0x0d28;

function isDapLink(transport: TransportDescriptor): boolean {
  return transport.usbFilters?.some((filter) => filter.vendorId === DAPLINK_VENDOR) ?? false;
}

/** The transport kinds that have a browser driver. */
const DRIVERS: Partial<Record<TransportKind, DriverEntry>> = {
  'webusb-daplink': {
    create: () => new DapLinkUsbDriver(),
    // The Edison V3 has another protocol.
    accepts: isDapLink,
  },
  'webhid-daplink': { create: () => new DapLinkHidDriver(), accepts: isDapLink },
  'webble-pybricks': { create: () => new PybricksBleDriver() },
  'webserial-pybricks': { create: () => new PybricksSerialDriver() },
  // Only for boards whose bootloader the lab knows.
  'webserial-stk500': {
    create: () => new Stk500SerialDriver(),
    accepts: (transport) => transport.stk500 !== undefined,
  },
  // Only for robots whose chip the lab knows.
  'webserial-progbob': {
    create: () => new ProgbobSerialDriver(),
    accepts: (transport) => transport.isp !== undefined,
  },
  // Only for devices with a raw REPL; the mBot 2 speaks another protocol on its serial port.
  'webserial-repl': {
    create: () => new MicroPythonReplSerialDriver(),
    accepts: (transport) => transport.rawRepl === true,
  },
};

/** Registers or replaces the driver of a transport kind, e.g. a fake one in tests. */
export function registerDriver(kind: TransportKind, factory: DriverFactory): void {
  DRIVERS[kind] = { create: factory };
}

/** Whether the lab has a browser driver for the transport. */
export function hasDriver(transport: TransportDescriptor): boolean {
  const entry = DRIVERS[transport.kind];
  return entry !== undefined && (entry.accepts?.(transport) ?? true);
}

/** Creates the drivers of each transport kind. */
export class WebHardwareConnectionManager {
  constructor(
    private readonly capabilities: () => BrowserCapabilities = detectBrowserHardwareCapabilities,
  ) {}

  isTransportSupportedInBrowser(kind: TransportKind): boolean {
    return isTransportSupportedInBrowser(kind, this.capabilities());
  }

  /**
   * The first of the robot's transports that the lab can use in this browser: a browser driver or
   * the token daemon; undefined if the program can only be downloaded.
   */
  pickTransport(transports: readonly TransportDescriptor[]): TransportDescriptor | undefined {
    return transports.find(
      (transport) =>
        (transport.kind === 'token-daemon' || hasDriver(transport)) &&
        this.isTransportSupportedInBrowser(transport.kind),
    );
  }

  /**
   * The robot's transports that have a browser driver which this browser lacks the API for, if
   * none of its transports can be used, so that the program could only be downloaded.
   */
  unsupportedDriverTransports(transports: readonly TransportDescriptor[]): TransportDescriptor[] {
    if (this.pickTransport(transports)) return [];
    return transports.filter((transport) => hasDriver(transport));
  }

  /** A new driver of the transport kind, or undefined if it has none. */
  createDriver(kind: TransportKind): HardwareTransportDriver | undefined {
    return DRIVERS[kind]?.create();
  }

  triggerBrowserFileDownload(payload: FlashPayload): void {
    if (typeof document === 'undefined') return;
    const fileName = `${payload.programName}.${payload.binaryExtension}`;
    const blob = new Blob([payloadBytes(payload)], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);
  }
}
