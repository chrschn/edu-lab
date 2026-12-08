/** Which hardware APIs the browser offers. */
import type { TransportKind } from '@edulab/protocol';

export interface BrowserCapabilities {
  webusb: boolean;
  webhid: boolean;
  webserial: boolean;
  webbluetooth: boolean;
  webaudio: boolean;
}

export function detectBrowserHardwareCapabilities(): BrowserCapabilities {
  // WebUSB, WebHID, WebSerial, and WebBluetooth are not part of TypeScript's DOM typings.
  const nav: object = typeof navigator !== 'undefined' ? navigator : {};
  const win: object = typeof window !== 'undefined' ? window : {};
  return {
    webusb: 'usb' in nav && Boolean(nav.usb),
    webhid: 'hid' in nav && Boolean(nav.hid),
    webserial: 'serial' in nav && Boolean(nav.serial),
    webbluetooth: 'bluetooth' in nav && Boolean(nav.bluetooth),
    webaudio:
      ('AudioContext' in win && Boolean(win.AudioContext)) ||
      ('webkitAudioContext' in win && Boolean(win.webkitAudioContext)),
  };
}

/** Whether the browser runs on a Linux desktop, where the user needs access to the device files. */
export function isLinuxDesktop(): boolean {
  if (typeof navigator === 'undefined') return false;
  // Android names Linux as well; ChromeOS doesn't.
  return /Linux/.test(navigator.userAgent) && !/Android/.test(navigator.userAgent);
}

/** A browser API that some transports need. */
export type BrowserApi = keyof BrowserCapabilities;

/** The browser API that the transport needs; undefined if it needs none of them. */
export function requiredBrowserApi(kind: TransportKind): BrowserApi | undefined {
  switch (kind) {
    case 'webusb-daplink':
      return 'webusb';
    case 'webhid-daplink':
      return 'webhid';
    case 'webserial-stk500':
    case 'webserial-progbob':
    case 'webserial-bossa':
    case 'webserial-esptool':
    case 'webserial-repl':
    case 'webserial-pybricks':
      return 'webserial';
    case 'webble-pybricks':
    case 'webble-wedo':
    case 'webble-uart':
      return 'webbluetooth';
    case 'webaudio-edison':
      return 'webaudio';
    case 'websocket-thymio':
    case 'token-daemon':
    case 'file-download':
    case 'sim-only':
      return undefined;
  }
}

/** Whether the browser has the API that the transport needs. */
export function isTransportSupportedInBrowser(
  kind: TransportKind,
  caps: BrowserCapabilities = detectBrowserHardwareCapabilities(),
): boolean {
  const api = requiredBrowserApi(kind);
  return api === undefined || caps[api];
}
