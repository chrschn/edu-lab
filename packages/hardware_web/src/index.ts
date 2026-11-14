import type { TransportDescriptor, TransportKind } from '@edulab/protocol';

export type ConnectionState =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'flashing'
  | 'running'
  | 'error';

export interface FlashPayload {
  programName: string;
  sourceCode?: string;
  compiledBase64?: string;
  binaryExtension: string;
  token?: string;
}

export interface BrowserCapabilities {
  webusb: boolean;
  webserial: boolean;
  webbluetooth: boolean;
  webaudio: boolean;
}

export function detectBrowserHardwareCapabilities(): BrowserCapabilities {
  // WebUSB, WebSerial, and WebBluetooth are not part of TypeScript's DOM typings.
  const nav: object = typeof navigator !== 'undefined' ? navigator : {};
  const win: object = typeof window !== 'undefined' ? window : {};
  return {
    webusb: 'usb' in nav && Boolean(nav.usb),
    webserial: 'serial' in nav && Boolean(nav.serial),
    webbluetooth: 'bluetooth' in nav && Boolean(nav.bluetooth),
    webaudio:
      ('AudioContext' in win && Boolean(win.AudioContext)) ||
      ('webkitAudioContext' in win && Boolean(win.webkitAudioContext)),
  };
}

const INTEL_HEX_RECORD = /^:[0-9a-fA-F]{10,}$/;

/** Parses Intel HEX into contiguous memory blocks for flashing. */
export function parseIntelHex(hexString: string): {
  startAddress: number;
  data: Uint8Array;
} {
  const lines = hexString.split(/\r?\n/);
  const bytes: number[] = [];
  let startAddress = 0;
  let firstAddressSet = false;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    // Only well-formed records are parsed, so parseInt never silently ignores trailing garbage.
    if (!INTEL_HEX_RECORD.test(line)) continue;
    const byteCount = parseInt(line.slice(1, 3), 16);
    const address = parseInt(line.slice(3, 7), 16);
    const recordType = parseInt(line.slice(7, 9), 16);

    if (recordType === 0x00) {
      if (!firstAddressSet) {
        startAddress = address;
        firstAddressSet = true;
      }
      for (let i = 0; i < byteCount; i++) {
        const b = parseInt(line.slice(9 + i * 2, 11 + i * 2), 16);
        bytes.push(b);
      }
    } else if (recordType === 0x01) {
      break;
    }
  }

  return { startAddress, data: new Uint8Array(bytes) };
}

/** Builds the STK500v1 page-load packets of AVR boards. */
export function buildStk500v1FlashPackets(
  firmwareBytes: Uint8Array,
  pageSize = 128,
): Array<{ loadAddressCmd: Uint8Array; progPageCmd: Uint8Array }> {
  const pages: Array<{ loadAddressCmd: Uint8Array; progPageCmd: Uint8Array }> = [];
  const STK_LOAD_ADDRESS = 0x55;
  const STK_PROG_PAGE = 0x64;
  const CRC_EOP = 0x20;

  for (let offset = 0; offset < firmwareBytes.length; offset += pageSize) {
    const chunk = firmwareBytes.subarray(offset, Math.min(offset + pageSize, firmwareBytes.length));
    const wordAddr = offset >> 1;
    const loadAddressCmd = new Uint8Array([
      STK_LOAD_ADDRESS,
      wordAddr & 0xff,
      (wordAddr >> 8) & 0xff,
      CRC_EOP,
    ]);
    const progPageCmd = new Uint8Array(4 + chunk.length + 1);
    progPageCmd[0] = STK_PROG_PAGE;
    progPageCmd[1] = (chunk.length >> 8) & 0xff;
    progPageCmd[2] = chunk.length & 0xff;
    progPageCmd[3] = 0x46; // 'F' Flash memory
    progPageCmd.set(chunk, 4);
    progPageCmd[4 + chunk.length] = CRC_EOP;
    pages.push({ loadAddressCmd, progPageCmd });
  }
  return pages;
}

/** Builds the GATT output commands of the LEGO WeDo 2.0. */
export const WedoBleProtocol = {
  HUB_SERVICE_UUID: '00001523-1212-efde-1523-785feabcd123',
  IO_SERVICE_UUID: '00004f0e-1212-efde-1523-785feabcd123',
  OUTPUT_CHAR_UUID: '00001565-1212-efde-1523-785feabcd123',

  buildMotorPowerCommand(portId: number, speedPercent: number): Uint8Array {
    const clamped = Math.max(-100, Math.min(100, Math.round(speedPercent)));
    return new Uint8Array([portId & 0xff, 0x01, 0x01, clamped & 0xff]);
  },

  buildPiezoToneCommand(frequencyHz: number, durationMs: number): Uint8Array {
    const freq = Math.max(0, Math.min(65535, Math.round(frequencyHz)));
    const dur = Math.max(0, Math.min(65535, Math.round(durationMs)));
    return new Uint8Array([
      0x05,
      0x02,
      0x04,
      freq & 0xff,
      (freq >> 8) & 0xff,
      dur & 0xff,
      (dur >> 8) & 0xff,
    ]);
  },
};

/** A driver that transfers programs to a robot. */
export interface HardwareTransportDriver {
  readonly kind: TransportKind;
  connect(descriptor: TransportDescriptor): Promise<void>;
  flashAndRun(
    payload: FlashPayload,
    onProgress?: (percent: number, statusText: string) => void,
  ): Promise<void>;
  disconnect(): Promise<void>;
  interrupt?(): Promise<void>;
}

/** Creates the driver of each transport kind. */
export class WebHardwareConnectionManager {
  state: ConnectionState = 'disconnected';
  activeTransport: TransportDescriptor | null = null;
  lastLog = '';

  isTransportSupportedInBrowser(kind: TransportKind): boolean {
    const caps = detectBrowserHardwareCapabilities();
    switch (kind) {
      case 'webusb-daplink':
        return caps.webusb;
      case 'webserial-stk500':
      case 'webserial-progbob':
      case 'webserial-bossa':
      case 'webserial-esptool':
      case 'webserial-repl':
        return caps.webserial;
      case 'webble-pybricks':
      case 'webble-wedo':
      case 'webble-uart':
        return caps.webbluetooth;
      case 'webaudio-edison':
        return caps.webaudio;
      case 'websocket-thymio':
      case 'token-daemon':
      case 'file-download':
      case 'sim-only':
        return true;
    }
  }

  triggerBrowserFileDownload(payload: FlashPayload): void {
    if (typeof document === 'undefined') return;
    const fileName = `${payload.programName}.${payload.binaryExtension}`;
    const bytes = payload.compiledBase64
      ? Uint8Array.from(atob(payload.compiledBase64), (c) => c.charCodeAt(0))
      : new TextEncoder().encode(payload.sourceCode ?? '');
    const blob = new Blob([bytes], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);
  }
}
