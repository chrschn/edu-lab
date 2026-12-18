import type { TransportDescriptor, TransportKind } from '@edulab/protocol';
import { describe, expect, it } from 'vitest';
import { hexFlashImage } from '../flash_image.js';
import type { HardwareTransportDriver } from '../index.js';
import {
  WebHardwareConnectionManager,
  WedoBleProtocol,
  buildStk500v1FlashPackets,
  parseIntelHex,
  registerDriver,
} from '../index.js';

describe('@edulab/hardware-web', () => {
  it('parses Intel HEX and builds STK500v1 AVR flash packets', () => {
    const sampleHex = [':040000000C943400B8', ':00000001FF'].join('\n');
    const parsed = parseIntelHex(sampleHex);
    expect(parsed.startAddress).toBe(0);
    expect(Array.from(parsed.data)).toEqual([0x0c, 0x94, 0x34, 0x00]);

    const pages = buildStk500v1FlashPackets(parsed.data, 128);
    expect(pages).toHaveLength(1);
    expect(pages[0].loadAddressCmd[0]).toBe(0x55);
    expect(pages[0].progPageCmd[0]).toBe(0x64);
  });

  it('builds LEGO WeDo 2.0 GATT motor and piezo commands', () => {
    const motorCmd = WedoBleProtocol.buildMotorPowerCommand(1, 75);
    expect(Array.from(motorCmd)).toEqual([1, 1, 1, 75]);

    const toneCmd = WedoBleProtocol.buildPiezoToneCommand(440, 500);
    expect(toneCmd[0]).toBe(0x05);
    expect(toneCmd[3] | (toneCmd[4] << 8)).toBe(440);
    expect(toneCmd[5] | (toneCmd[6] << 8)).toBe(500);
  });

  it('rejects extended linear HEX addresses exceeding maxBytes before allocating', () => {
    // Type 0x04 record setting upper 16 bits to 0xFFFF (near 4 GiB) + 1 data byte at 0xFFF0.
    const hugeHex = [':02000004FFFFFC', ':01FFF000AA66', ':00000001FF'].join('\n');
    expect(() =>
      hexFlashImage({
        programName: 'huge',
        binaryExtension: 'hex',
        compiledBase64: Buffer.from(hugeHex, 'ascii').toString('base64'),
      }),
    ).toThrow('PROGRAM_TOO_LARGE');
  });
});

describe('WebHardwareConnectionManager', () => {
  const noApis = {
    webusb: false,
    webhid: false,
    webserial: false,
    webbluetooth: false,
    webaudio: false,
  };
  const ble: TransportDescriptor = { kind: 'webble-uart', labelI18nKey: 'TRANSPORT_WEBBLE_UART' };
  const daemon: TransportDescriptor = {
    kind: 'token-daemon',
    labelI18nKey: 'TRANSPORT_TOKEN_DAEMON',
  };
  const download: TransportDescriptor = {
    kind: 'file-download',
    labelI18nKey: 'TRANSPORT_FILE_DOWNLOAD',
  };
  const dapLink = (kind: TransportKind, vendorId: number): TransportDescriptor => ({
    kind,
    labelI18nKey: 'TRANSPORT_DAPLINK',
    usbFilters: [{ vendorId }],
  });

  it('picks the first transport with a driver that the browser supports, else the daemon', () => {
    const fake: HardwareTransportDriver = {
      kind: 'webble-uart',
      reportsProgramEnd: true,
      connect: () => Promise.resolve(),
      isConnected: () => false,
      deviceName: () => undefined,
      flashAndRun: () => Promise.resolve(),
      disconnect: () => Promise.resolve(),
      onEvent: () => () => undefined,
    };
    registerDriver('webble-uart', () => fake);
    const withBle = new WebHardwareConnectionManager(() => ({ ...noApis, webbluetooth: true }));
    const withoutBle = new WebHardwareConnectionManager(() => noApis);

    expect(withBle.pickTransport([ble, daemon])).toBe(ble);
    expect(withoutBle.pickTransport([ble, daemon])).toBe(daemon);
    expect(withBle.pickTransport([download])).toBeUndefined();
    expect(withBle.createDriver('webble-uart')).toBe(fake);
    expect(withBle.createDriver('webserial-bossa')).toBeUndefined();

    // Only robots that can't use any transport list their drivers as unsupported.
    expect(withoutBle.unsupportedDriverTransports([ble])).toEqual([ble]);
    expect(withoutBle.unsupportedDriverTransports([ble, daemon])).toEqual([]);
    expect(withBle.unsupportedDriverTransports([ble])).toEqual([]);
    expect(withoutBle.unsupportedDriverTransports([download])).toEqual([]);
  });

  it('uses DAPLink only for boards of its USB vendor', () => {
    const manager = new WebHardwareConnectionManager(() => ({
      ...noApis,
      webusb: true,
      webhid: true,
    }));
    for (const kind of ['webusb-daplink', 'webhid-daplink'] as const) {
      expect(manager.pickTransport([dapLink(kind, 0x0d28)])).toBeDefined();
      expect(manager.pickTransport([dapLink(kind, 0x16d0)])).toBeUndefined();
    }
  });

  it('flashes over WebUSB in browsers without WebHID', () => {
    const hid = dapLink('webhid-daplink', 0x0d28);
    const usb = dapLink('webusb-daplink', 0x0d28);
    const pick = (apis: Partial<typeof noApis>) =>
      new WebHardwareConnectionManager(() => ({ ...noApis, ...apis })).pickTransport([hid, usb]);
    expect(pick({ webusb: true, webhid: true })).toBe(hid);
    expect(pick({ webusb: true })).toBe(usb);
    expect(pick({})).toBeUndefined();
  });
});
