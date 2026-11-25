/** What the drivers share that flash programs onto boards with DAPLink firmware. */
import type { TransportDescriptor, TransportKind } from '@edulab/protocol';
import { flashHex } from '../daplink_protocol.js';
import type { PacketChannel } from '../daplink_protocol.js';
import { DriverEvents, HardwareError, payloadBytes } from '../transport.js';
import type {
  ConnectOptions,
  DriverEventListener,
  FlashPayload,
  HardwareTransportDriver,
} from '../transport.js';

/** How long a board may be gone, in ms: flashing can make it reconnect. */
const RECONNECT_TIME_MS = 5000;

/** The USB IDs of boards that a transport is for. */
export interface BoardFilter {
  vendorId: number;
  productId?: number;
}

/** A board as a browser API represents it. */
interface Board {
  readonly vendorId: number;
  readonly productId: number;
  readonly opened: boolean;
  close(): Promise<void>;
}

interface BoardEvent<B> {
  readonly device: B;
}

/** What WebUSB and WebHID have in common. */
interface BoardApi<B> {
  getDevices(): Promise<B[]>;
  addEventListener(type: 'connect' | 'disconnect', listener: (event: BoardEvent<B>) => void): void;
  removeEventListener(
    type: 'connect' | 'disconnect',
    listener: (event: BoardEvent<B>) => void,
  ): void;
}

export abstract class DapLinkDriver<B extends Board, A extends BoardApi<B>>
  implements HardwareTransportDriver
{
  abstract readonly kind: TransportKind;
  readonly reportsProgramEnd = false;
  private readonly events = new DriverEvents();
  private api: A | null = null;
  private device: B | null = null;
  /** Set while flashing. */
  private transfer: AbortController | null = null;
  /** Set while the board is gone. */
  private lostTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly browserApi: () => A | undefined) {}

  /** The board that the user selects, if they select one. */
  protected abstract requestDevice(api: A, filters: BoardFilter[]): Promise<B | undefined>;

  /** Throws if the board's firmware is known to be unable to flash. */
  protected abstract checkFirmware(device: B): void;

  /** Whether the plugged in device is the board that was gone. */
  protected abstract isSameBoard(lost: B, plugged: B): boolean;

  /** Writes the Intel HEX file to the board and restarts it; the signal ends that early. */
  protected flash(
    device: B,
    hex: Uint8Array,
    signal: AbortSignal,
    onProgress?: (fraction: number) => void,
  ): Promise<void> {
    return this.withBoard(device, (channel) => flashHex(channel, hex, onProgress), signal);
  }

  /** Opens the board while `use` exchanges packets with it; the signal ends that early. */
  protected abstract withBoard(
    device: B,
    use: (channel: PacketChannel) => Promise<void>,
    signal: AbortSignal,
  ): Promise<void>;

  async connect(descriptor: TransportDescriptor, options: ConnectOptions = {}): Promise<void> {
    const api = this.browserApi();
    if (!api) throw new HardwareError('NOT_SUPPORTED');
    const device = await this.selectDevice(
      api,
      descriptor.usbFilters ?? [],
      options.askUser ?? false,
    );
    this.checkFirmware(device);
    this.device = device;
    this.api = api;
    api.addEventListener('disconnect', this.onUnplugged);
    api.addEventListener('connect', this.onPlugged);
  }

  isConnected(): boolean {
    return this.device !== null;
  }

  /** Undefined, since the boards are all called "DAPLink CMSIS-DAP". */
  deviceName(): string | undefined {
    return undefined;
  }

  async flashAndRun(payload: FlashPayload, onProgress?: (fraction: number) => void): Promise<void> {
    if (!this.device) throw new HardwareError('NOT_CONNECTED');
    if (this.transfer) throw new HardwareError('BUSY');
    this.transfer = new AbortController();
    try {
      await this.flash(this.device, payloadBytes(payload), this.transfer.signal, onProgress);
    } finally {
      this.transfer = null;
    }
  }

  async disconnect(): Promise<void> {
    const device = this.device;
    this.forget();
    // Open only while flashing, which closing it ends.
    if (device?.opened) await device.close();
  }

  onEvent(listener: DriverEventListener): () => void {
    return this.events.subscribe(listener);
  }

  /** Whether the device is one of the boards that the transport is for. */
  protected matches(device: B, filters: readonly BoardFilter[]): boolean {
    return filters.some(
      ({ vendorId, productId }) =>
        device.vendorId === vendorId && (productId === undefined || device.productId === productId),
    );
  }

  /** The board the user granted access to before, unless they are asked, else one they select. */
  private async selectDevice(api: A, filters: BoardFilter[], askUser: boolean): Promise<B> {
    let selected: B | undefined;
    try {
      const granted = askUser
        ? []
        : (await api.getDevices()).filter((device) => this.matches(device, filters));
      // With several boards only the user knows which one is meant.
      selected = granted.length === 1 ? granted[0] : await this.requestDevice(api, filters);
    } catch (error) {
      throw new HardwareError('COMMUNICATION', String(error));
    }
    if (!selected) throw new HardwareError('NO_DEVICE_SELECTED');
    return selected;
  }

  private readonly onUnplugged = ({ device }: BoardEvent<B>): void => {
    if (device !== this.device) return;
    this.transfer?.abort();
    clearTimeout(this.lostTimer);
    this.lostTimer = setTimeout(() => {
      this.forget();
      this.events.emit({ kind: 'disconnected' });
    }, RECONNECT_TIME_MS);
  };

  private readonly onPlugged = ({ device }: BoardEvent<B>): void => {
    if (!this.device || this.lostTimer === undefined) return;
    if (!this.isSameBoard(this.device, device)) return;
    this.clearLostTimer();
    this.device = device;
  };

  private clearLostTimer(): void {
    clearTimeout(this.lostTimer);
    this.lostTimer = undefined;
  }

  private forget(): void {
    this.clearLostTimer();
    this.transfer?.abort();
    this.api?.removeEventListener('disconnect', this.onUnplugged);
    this.api?.removeEventListener('connect', this.onPlugged);
    this.api = null;
    this.device = null;
  }
}
