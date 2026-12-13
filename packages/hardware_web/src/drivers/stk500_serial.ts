/**
 * Flashes programs onto AVR boards with an STK500v1 bootloader (Optiboot of the Arduino Uno, or the
 * older ATmegaBOOT), e.g. the mBot, over USB serial. The board starts the program after the
 * bootloader is left, and the driver then reads what the program prints, until the next flash.
 */
import { ARDUINO_SERIAL_BAUD_RATE } from '@edulab/protocol';
import type { Stk500Bootloader, TransportDescriptor } from '@edulab/protocol';
import type { HexRecord } from '../intel_hex.js';
import { parseHexRecords } from '../intel_hex.js';
import { buildStk500v1FlashPackets } from '../stk500.js';
import { DriverEvents, HardwareError } from '../transport.js';
import type { DriverEventListener, FlashPayload, HardwareTransportDriver } from '../transport.js';
import { browserSerial } from '../web_serial.js';
import type { SerialApi, SerialPortLike } from '../web_serial.js';

const STK_GET_SYNC = 0x30;
const STK_ENTER_PROGMODE = 0x50;
const STK_LEAVE_PROGMODE = 0x51;
const STK_READ_PAGE = 0x74;
const STK_READ_SIGN = 0x75;
const CRC_EOP = 0x20;
const STK_INSYNC = 0x14;
const STK_OK = 0x10;

/** How often the board is asked for its sync after the reset; the bootloader waits about 1 s. */
const SYNC_ATTEMPTS = 10;
const SYNC_TIMEOUT_MS = 200;
/** How long the board may take to answer a command, in ms. */
const ANSWER_TIMEOUT_MS = 1000;

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export class Stk500SerialDriver implements HardwareTransportDriver {
  readonly kind = 'webserial-stk500';
  readonly reportsProgramEnd = false;
  private readonly events = new DriverEvents();
  private api: SerialApi | null = null;
  private port: SerialPortLike | null = null;
  private bootloaders: readonly Stk500Bootloader[] = [];
  private flashing = false;
  /** The bytes the board sent and nobody read yet, while the port is open. */
  private received: number[] = [];
  private receivedChanged: (() => void) | null = null;
  /** Reads the running program's output, from the flash until the next one or the disconnect. */
  private monitor: { reader: ReadableStreamDefaultReader<Uint8Array>; done: Promise<void> } | null =
    null;

  constructor(private readonly serial: () => SerialApi | undefined = browserSerial) {}

  async connect(descriptor: TransportDescriptor): Promise<void> {
    const serial = this.serial();
    if (!serial) throw new HardwareError('NOT_SUPPORTED');
    if (!descriptor.stk500) throw new HardwareError('NOT_SUPPORTED', 'The board is unknown.');
    try {
      this.port = await serial.requestPort({
        filters: (descriptor.usbFilters ?? []).map((f) => ({
          usbVendorId: f.vendorId,
          ...(f.productId === undefined ? {} : { usbProductId: f.productId }),
        })),
      });
    } catch (error) {
      // The user closed the browser's port chooser.
      if (error instanceof Error && error.name === 'NotFoundError') {
        throw new HardwareError('NO_DEVICE_SELECTED');
      }
      throw new HardwareError('COMMUNICATION', String(error));
    }
    this.api = serial;
    this.bootloaders = descriptor.stk500;
    serial.addEventListener('disconnect', this.onDisconnected);
  }

  isConnected(): boolean {
    return this.port !== null;
  }

  deviceName(): string | undefined {
    return undefined;
  }

  async flashAndRun(payload: FlashPayload, onProgress?: (fraction: number) => void): Promise<void> {
    const { port, bootloaders } = this;
    if (!port || bootloaders.length === 0) throw new HardwareError('NOT_CONNECTED');
    if (this.flashing) throw new HardwareError('BUSY');
    const image = flashImage(payload);
    if (bootloaders.every((bootloader) => image.length > bootloader.flashBytes)) {
      throw new HardwareError('PROGRAM_TOO_LARGE');
    }
    this.flashing = true;
    try {
      await this.stopMonitor(port);
      // The board's bootloader is the first one that answers at its baud rate.
      for (const bootloader of bootloaders) {
        if (await this.flashWith(port, bootloader, image, onProgress)) {
          await this.startMonitor(port);
          return;
        }
      }
      const baudRates = bootloaders.map((bootloader) => bootloader.baudRate).join(' or ');
      throw new HardwareError(
        'COMMUNICATION',
        `The board did not answer at ${baudRates} baud; is it switched on?`,
      );
    } finally {
      this.flashing = false;
    }
  }

  async disconnect(): Promise<void> {
    this.api?.removeEventListener('disconnect', this.onDisconnected);
    this.api = null;
    const { port } = this;
    this.port = null;
    if (port) await this.stopMonitor(port);
  }

  onEvent(listener: DriverEventListener): () => void {
    return this.events.subscribe(listener);
  }

  /** Flashes the image if the board answers as the bootloader; false if it doesn't answer. */
  private async flashWith(
    port: SerialPortLike,
    bootloader: Stk500Bootloader,
    image: Uint8Array,
    onProgress?: (fraction: number) => void,
  ): Promise<boolean> {
    try {
      await port.open({ baudRate: bootloader.baudRate });
    } catch (error) {
      // Browsers don't tell whether the port is in use or the user may not open it.
      throw new HardwareError('PORT_OPEN_FAILED', String(error));
    }
    const { readable, writable } = port;
    const reader = readable?.getReader();
    const writer = writable?.getWriter();
    try {
      if (!reader || !writer) throw new HardwareError('COMMUNICATION', 'The port has no streams.');
      void this.readLoop(reader);
      const send = async (bytes: Uint8Array, answerLength = 0): Promise<Uint8Array> => {
        await writer.write(bytes);
        return this.answer(answerLength, ANSWER_TIMEOUT_MS);
      };
      await this.resetIntoBootloader(port);
      if (!(await this.sync(writer))) return false;
      const signature = await send(new Uint8Array([STK_READ_SIGN, CRC_EOP]), 3);
      if (!bootloader.signature.every((byte, i) => byte === signature[i])) {
        throw new HardwareError('FLASH_FAILED', `The board is another one (${hex(signature)}).`);
      }
      if (image.length > bootloader.flashBytes) throw new HardwareError('PROGRAM_TOO_LARGE');
      await send(new Uint8Array([STK_ENTER_PROGMODE, CRC_EOP]));
      const pages = buildStk500v1FlashPackets(image, bootloader.pageSize);
      for (const [i, { loadAddressCmd, progPageCmd }] of pages.entries()) {
        await send(loadAddressCmd);
        await send(progPageCmd);
        onProgress?.((i + 1) / (2 * pages.length));
      }
      for (const [i, { loadAddressCmd, progPageCmd }] of pages.entries()) {
        await send(loadAddressCmd);
        const length = progPageCmd.length - 5;
        const page = await send(
          new Uint8Array([STK_READ_PAGE, length >> 8, length & 0xff, 0x46, CRC_EOP]),
          length,
        );
        if (!page.every((byte, j) => byte === progPageCmd[4 + j])) {
          throw new HardwareError('FLASH_FAILED', 'The flash differs from the program.');
        }
        onProgress?.((pages.length + i + 1) / (2 * pages.length));
      }
      // The bootloader starts the program once it is left.
      await send(new Uint8Array([STK_LEAVE_PROGMODE, CRC_EOP]));
      return true;
    } catch (error) {
      if (error instanceof HardwareError) throw error;
      throw new HardwareError('COMMUNICATION', String(error));
    } finally {
      // Without these locks released, the port can't be closed, and so not be opened again.
      await reader?.cancel().catch(() => undefined);
      reader?.releaseLock();
      writer?.releaseLock();
      // Closing fails if the board is gone.
      await port.close().catch(() => undefined);
      this.received = [];
    }
  }

  /** Opens the port at the program's baud rate and passes on what the program prints. */
  private async startMonitor(port: SerialPortLike): Promise<void> {
    try {
      // Opening the port resets the board, so the program starts once more and none of its
      // output is missed.
      await port.open({ baudRate: ARDUINO_SERIAL_BAUD_RATE });
    } catch {
      // The program runs anyway; only its output is lost.
      return;
    }
    const reader = port.readable?.getReader();
    if (!reader) {
      await port.close().catch(() => undefined);
      return;
    }
    const decoder = new TextDecoder();
    const read = async (): Promise<void> => {
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          const text = decoder.decode(value, { stream: true });
          if (text) this.events.emit({ kind: 'output', text });
        }
      } catch {
        // Reading fails when the port is closed or the board unplugged.
      }
    };
    this.monitor = { reader, done: read() };
  }

  /** Stops reading the program's output and closes the port, so that it can be flashed. */
  private async stopMonitor(port: SerialPortLike): Promise<void> {
    const { monitor } = this;
    if (!monitor) return;
    this.monitor = null;
    await monitor.reader.cancel().catch(() => undefined);
    await monitor.done;
    monitor.reader.releaseLock();
    // Closing fails if the board is gone.
    await port.close().catch(() => undefined);
  }

  /** Resets the board, as the Arduino IDE does, which then runs its bootloader for a while. */
  private async resetIntoBootloader(port: SerialPortLike): Promise<void> {
    await port.setSignals({ dataTerminalReady: false, requestToSend: false });
    await wait(250);
    await port.setSignals({ dataTerminalReady: true, requestToSend: true });
    await wait(50);
    this.received = [];
  }

  /** Asks the bootloader for its sync until it answers; false if it never does. */
  private async sync(writer: WritableStreamDefaultWriter<Uint8Array>): Promise<boolean> {
    for (let attempt = 0; attempt < SYNC_ATTEMPTS; attempt++) {
      this.received = [];
      await writer.write(new Uint8Array([STK_GET_SYNC, CRC_EOP]));
      try {
        await this.answer(0, SYNC_TIMEOUT_MS);
        // The answers to earlier attempts may follow.
        await wait(SYNC_TIMEOUT_MS);
        this.received = [];
        return true;
      } catch {
        // The bootloader isn't running yet, or the answer was mixed with the program's output,
        // which this drops.
      }
    }
    return false;
  }

  /** The `length` bytes of the board's answer between `STK_INSYNC` and `STK_OK`. */
  private async answer(length: number, timeoutMs: number): Promise<Uint8Array> {
    const bytes = await this.read(length + 2, timeoutMs);
    if (bytes[0] !== STK_INSYNC || bytes[length + 1] !== STK_OK) {
      throw new HardwareError('COMMUNICATION', `Unexpected answer: ${hex(bytes)}.`);
    }
    return bytes.subarray(1, length + 1);
  }

  private read(length: number, timeoutMs: number): Promise<Uint8Array> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.receivedChanged = null;
        reject(new HardwareError('COMMUNICATION', 'The board did not answer.'));
      }, timeoutMs);
      const check = () => {
        if (this.received.length < length) return;
        clearTimeout(timer);
        this.receivedChanged = null;
        resolve(new Uint8Array(this.received.splice(0, length)));
      };
      this.receivedChanged = check;
      check();
    });
  }

  private async readLoop(reader: ReadableStreamDefaultReader<Uint8Array>): Promise<void> {
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        this.received.push(...value);
        this.receivedChanged?.();
      }
    } catch {
      // Reading fails when the port is closed or the board unplugged.
    }
  }

  private readonly onDisconnected = (event: Event): void => {
    if (!this.port || !Object.is(event.target, this.port)) return;
    void this.disconnect();
    this.events.emit({ kind: 'disconnected' });
  };
}

/** The program's bytes from address 0, unused gaps erased. */
function flashImage(payload: FlashPayload): Uint8Array {
  if (!payload.compiledBase64) throw new HardwareError('FLASH_FAILED', 'The program is no HEX.');
  const records = hexRecords(atob(payload.compiledBase64));
  const end = Math.max(0, ...records.map((r) => r.address + r.data.length));
  const image = new Uint8Array(end).fill(0xff);
  for (const { address, data } of records) image.set(data, address);
  return image;
}

function hexRecords(hexFile: string): HexRecord[] {
  try {
    return parseHexRecords(hexFile);
  } catch (error) {
    throw new HardwareError('FLASH_FAILED', String(error));
  }
}

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(' ');
}
