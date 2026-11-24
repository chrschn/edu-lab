/** Flashes programs onto boards with DAPLink firmware over WebHID, e.g. the Calliope mini 1.x. */
import { DAPLINK_USAGE, withDapLinkHid } from '../daplink_hid_transport.js';
import type { PacketChannel } from '../daplink_protocol.js';
import { browserHid } from '../web_hid.js';
import type { HidApi, HidDevice } from '../web_hid.js';
import { DapLinkDriver } from './daplink.js';
import type { BoardFilter } from './daplink.js';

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
