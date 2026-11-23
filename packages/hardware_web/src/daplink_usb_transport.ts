/** Exchanges DAPLink packets with a board over WebUSB. */
import { DAPLINK_PACKET_SIZE } from './daplink_protocol.js';
import type { PacketExchange } from './daplink_protocol.js';
import { HardwareError } from './transport.js';
import type { UsbControlSetup, UsbDevice } from './web_usb.js';

const VENDOR_CLASS = 0xff;

/** HID's requests, which DAPLink also answers on its WebUSB interface. */
const GET_REPORT = { request: 0x01, value: 0x0100 };
const SET_REPORT = { request: 0x09, value: 0x0200 };

/** How long the board may take to answer, in ms; erasing the flash memory takes the longest. */
const ANSWER_TIMEOUT_MS = 10_000;

/** The interface of a board that takes DAPLink packets. */
export interface DapLinkInterface {
  configurationValue: number;
  interfaceNumber: number;
  /** The endpoints for the packets; without them they are control transfers. */
  endpoints?: { in: number; out: number };
}

/** The board's DAPLink interface; undefined if its firmware has none for browsers. */
export function findDapLinkInterface(device: UsbDevice): DapLinkInterface | undefined {
  let found: DapLinkInterface | undefined;
  for (const { configurationValue, interfaces } of device.configurations) {
    for (const { interfaceNumber, alternates } of interfaces) {
      const alternate = alternates.find((a) => a.interfaceClass === VENDOR_CLASS);
      if (!alternate) continue;
      const input = alternate.endpoints.find((e) => e.direction === 'in');
      const output = alternate.endpoints.find((e) => e.direction === 'out');
      if (input && output) {
        const endpoints = { in: input.endpointNumber, out: output.endpointNumber };
        return { configurationValue, interfaceNumber, endpoints };
      }
      found ??= { configurationValue, interfaceNumber };
    }
  }
  return found;
}

/** Opens the board while `use` exchanges packets with it, so that other pages can use it too. */
export async function withDapLink(
  device: UsbDevice,
  dapLink: DapLinkInterface,
  use: (exchange: PacketExchange) => Promise<void>,
): Promise<void> {
  try {
    await device.open();
    await device.selectConfiguration(dapLink.configurationValue);
    await device.claimInterface(dapLink.interfaceNumber);
    await use((packet) => withTimeout(exchangePacket(device, dapLink, packet)));
  } catch (error) {
    if (error instanceof HardwareError) throw error;
    throw new HardwareError('COMMUNICATION', String(error));
  } finally {
    // Fails if the board was unplugged, which is reported already.
    await device.close().catch(() => undefined);
  }
}

async function exchangePacket(
  device: UsbDevice,
  { interfaceNumber, endpoints }: DapLinkInterface,
  packet: Uint8Array<ArrayBuffer>,
): Promise<Uint8Array> {
  if (endpoints) {
    await device.transferOut(endpoints.out, packet);
    return bytes(await device.transferIn(endpoints.in, DAPLINK_PACKET_SIZE));
  }
  const setup = (report: typeof GET_REPORT): UsbControlSetup => ({
    requestType: 'class',
    recipient: 'interface',
    index: interfaceNumber,
    ...report,
  });
  await device.controlTransferOut(setup(SET_REPORT), packet);
  return bytes(await device.controlTransferIn(setup(GET_REPORT), DAPLINK_PACKET_SIZE));
}

function bytes({ data }: { data?: DataView }): Uint8Array {
  return data ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : new Uint8Array();
}

/** Rejects if the board doesn't answer in time, since USB transfers wait without limit. */
async function withTimeout<T>(answer: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(
      () => reject(new HardwareError('COMMUNICATION', 'The board did not answer.')),
      ANSWER_TIMEOUT_MS,
    );
  });
  try {
    return await Promise.race([answer, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
