/** Flashes programs onto boards with DAPLink firmware over WebHID, e.g. the Calliope mini 1.x. */
import { DAPLINK_USAGE, withDapLinkHid } from '../daplink_hid_transport.js';
import type { PacketChannel } from '../daplink_protocol.js';
import { parseHexRecords } from '../intel_hex.js';
import type { HexRecord } from '../intel_hex.js';
import { flashNrf51 } from '../nrf51_flash.js';
import { HardwareError } from '../transport.js';
import { browserHid } from '../web_hid.js';
import type { HidApi, HidDevice } from '../web_hid.js';
import { DapLinkDriver } from './daplink.js';
import type { BoardFilter } from './daplink.js';

/** How often writing the flash memory directly is tried. */
const SWD_ATTEMPTS = 2;

export class DapLinkHidDriver extends DapLinkDriver<HidDevice, HidApi> {
  readonly kind = 'webhid-daplink';

  constructor(hid: () => HidApi | undefined = browserHid) {
    super(hid);
  }

  protected override matches(device: HidDevice, filters: readonly BoardFilter[]): boolean {
    return super.matches(device, filters) && isDapLink(device);
  }

  protected async requestDevice(
    hid: HidApi,
    filters: BoardFilter[],
  ): Promise<HidDevice | undefined> {
    const selected = await hid.requestDevice({
      filters: filters.map((filter) => ({ ...filter, ...DAPLINK_USAGE })),
    });
    return selected.find(isDapLink);
  }

  /** Accepts every board, since old firmware shows only when it refuses to flash. */
  protected checkFirmware(): void {}

  /** Whether it's the same kind of board, since WebHID tells no serial number. */
  protected isSameBoard(lost: HidDevice, plugged: HidDevice): boolean {
    return (
      plugged.vendorId === lost.vendorId &&
      plugged.productId === lost.productId &&
      isDapLink(plugged)
    );
  }

  /** Writes the flash memory of an nRF51 directly, which is faster, else uses flash commands. */
  protected override async flash(
    device: HidDevice,
    hex: Uint8Array,
    signal: AbortSignal,
    onProgress?: (fraction: number) => void,
  ): Promise<void> {
    // A damaged file fails here, before the board's program is erased.
    const records = hexRecords(hex);
    let reported = 0;
    // A second attempt doesn't set the progress back.
    const report = (fraction: number): void => {
      if (fraction > reported) onProgress?.((reported = fraction));
    };
    let swdError: unknown;
    for (let i = 0; i < SWD_ATTEMPTS; i++) {
      try {
        // Each attempt opens the board, as a lost answer leaves the channel out of step.
        if (await this.flashOverSwd(device, records, signal, report)) return;
        break;
      } catch (error) {
        if (signal.aborted || !isTransferError(error)) throw error;
        swdError = error;
      }
    }
    try {
      await super.flash(device, hex, signal, onProgress);
    } catch (error) {
      // Without flash commands in the firmware, the problem is what went wrong before.
      throw isOutdated(error) ? (swdError ?? error) : error;
    }
  }

  /** Writes the program to the board's chip and returns true, or false for unsupported chips. */
  private async flashOverSwd(
    device: HidDevice,
    records: readonly HexRecord[],
    signal: AbortSignal,
    onProgress: (fraction: number) => void,
  ): Promise<boolean> {
    let flashed = false;
    const use = async (channel: PacketChannel): Promise<void> => {
      flashed = await flashNrf51(channel, records, onProgress);
    };
    await this.withBoard(device, use, signal);
    return flashed;
  }

  protected withBoard(
    device: HidDevice,
    use: (channel: PacketChannel) => Promise<void>,
    signal: AbortSignal,
  ): Promise<void> {
    return withDapLinkHid(device, use, signal);
  }
}

function isDapLink(device: HidDevice): boolean {
  return device.collections.some(
    ({ usagePage, usage }) =>
      usagePage === DAPLINK_USAGE.usagePage && usage === DAPLINK_USAGE.usage,
  );
}

function isTransferError(error: unknown): boolean {
  return (
    error instanceof HardwareError &&
    (error.code === 'COMMUNICATION' || error.code === 'FLASH_FAILED')
  );
}

function isOutdated(error: unknown): boolean {
  return error instanceof HardwareError && error.code === 'INTERFACE_OUTDATED';
}

function hexRecords(hex: Uint8Array): HexRecord[] {
  try {
    return parseHexRecords(new TextDecoder().decode(hex));
  } catch (error) {
    throw new HardwareError('FLASH_FAILED', String(error));
  }
}
