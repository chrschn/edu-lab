/** Picks how a program reaches the robot and creates the browser drivers. */
import type { TransportDescriptor, TransportKind } from '@edulab/protocol';
import type { BrowserCapabilities } from './capabilities.js';
import {
  detectBrowserHardwareCapabilities,
  isTransportSupportedInBrowser,
} from './capabilities.js';
import { PybricksBleDriver } from './drivers/pybricks_ble.js';
import type { FlashPayload, HardwareTransportDriver } from './transport.js';
import { payloadBytes } from './transport.js';

/** Creates a driver of one transport kind. */
export type DriverFactory = () => HardwareTransportDriver;

/** The transport kinds that have a browser driver. */
const DRIVER_FACTORIES: Partial<Record<TransportKind, DriverFactory>> = {
  'webble-pybricks': () => new PybricksBleDriver(),
};

/** Registers or replaces the driver of a transport kind, e.g. a fake one in tests. */
export function registerDriver(kind: TransportKind, factory: DriverFactory): void {
  DRIVER_FACTORIES[kind] = factory;
}

/** Whether the lab has a browser driver for the transport kind. */
export function hasDriver(kind: TransportKind): boolean {
  return kind in DRIVER_FACTORIES;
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
        (transport.kind === 'token-daemon' || hasDriver(transport.kind)) &&
        this.isTransportSupportedInBrowser(transport.kind),
    );
  }

  /**
   * The robot's transports that have a browser driver which this browser lacks the API for, if
   * none of its transports can be used, so that the program could only be downloaded.
   */
  unsupportedDriverTransports(transports: readonly TransportDescriptor[]): TransportDescriptor[] {
    if (this.pickTransport(transports)) return [];
    return transports.filter((transport) => hasDriver(transport.kind));
  }

  /** A new driver of the transport kind, or undefined if it has none. */
  createDriver(kind: TransportKind): HardwareTransportDriver | undefined {
    return DRIVER_FACTORIES[kind]?.();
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
