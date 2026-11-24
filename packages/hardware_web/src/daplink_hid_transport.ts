/** Exchanges DAPLink packets with a board over WebHID. */
import { isAnswerTo } from './daplink_protocol.js';
import type { PacketChannel } from './daplink_protocol.js';
import { HardwareError } from './transport.js';
import type { HidDevice, HidInputReportEvent } from './web_hid.js';

/** The usage of DAPLink's HID interface. */
export const DAPLINK_USAGE = { usagePage: 0xff00, usage: 1 } as const;

/** DAPLink's packets have no report ID. */
const REPORT_ID = 0;

/** Two keep the board busy; it buffers five packets, but more than two are no faster. */
const MAX_IN_FLIGHT = 2;

interface PendingPacket {
  packet: Uint8Array;
  resolve: (answer: Uint8Array) => void;
  reject: (error: HardwareError) => void;
}

/**
 * Opens the board while `use` exchanges packets with it, so that other pages can use it too.
 *
 * @param signal Ends waiting for answers, as the browser doesn't report that none will come.
 */
export async function withDapLinkHid(
  device: HidDevice,
  use: (channel: PacketChannel) => Promise<void>,
  signal: AbortSignal,
): Promise<void> {
  const pending: PendingPacket[] = [];
  const onReport = ({ data }: HidInputReportEvent): void => {
    const answer = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    // Not if a transfer that was cut off or another program left the answer behind.
    if (pending.length > 0 && isAnswerTo(pending[0].packet, answer)) {
      pending.shift()?.resolve(answer);
    }
  };
  const onAbort = (): void => {
    for (const { reject } of pending.splice(0)) reject(closedError());
  };
  const exchange = (packet: Uint8Array<ArrayBuffer>): Promise<Uint8Array> =>
    new Promise((resolve, reject) => {
      if (signal.aborted) throw closedError();
      pending.push({ packet, resolve, reject });
      device.sendReport(REPORT_ID, packet).catch(reject);
    });

  signal.addEventListener('abort', onAbort);
  device.addEventListener('inputreport', onReport);
  try {
    await device.open();
    await use({ maxInFlight: MAX_IN_FLIGHT, exchange });
  } catch (error) {
    if (error instanceof HardwareError) throw error;
    throw new HardwareError('COMMUNICATION', String(error));
  } finally {
    signal.removeEventListener('abort', onAbort);
    device.removeEventListener('inputreport', onReport);
    // Fails if the board was unplugged, which is reported already.
    await device.close().catch(() => undefined);
  }
}

function closedError(): HardwareError {
  return new HardwareError('COMMUNICATION', 'The connection was closed.');
}
