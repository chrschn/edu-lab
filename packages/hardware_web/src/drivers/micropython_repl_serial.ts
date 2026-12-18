/**
 * Runs programs on MicroPython devices over USB serial with the raw REPL, e.g. SPIKE hubs with
 * the LEGO firmware: the program is sent as source and executed at once.
 */
import type { TransportDescriptor } from '@edulab/protocol';
import { DriverEvents, HardwareError, payloadBytes } from '../transport.js';
import type { DriverEventListener, FlashPayload, HardwareTransportDriver } from '../transport.js';
import { browserSerial } from '../web_serial.js';
import type { SerialApi, SerialPortLike } from '../web_serial.js';

const CTRL_A = 0x01;
const CTRL_C = 0x03;
const CTRL_D = 0x04;
const END_OF_SECTION = '\x04';

/** The REPL's prompt once it is in raw mode. */
const RAW_REPL_BANNER = 'raw REPL; CTRL-B to exit';
/** The raw REPL takes the source in chunks of this many bytes, with a pause in between. */
const CHUNK_SIZE = 256;
const CHUNK_PAUSE_MS = 10;
/** How long after a program the battery is read, as its voltage drops while motors turn, in ms. */
const BATTERY_DELAY_MS = 1500;
/** How long the device may take to answer, in ms. */
const ANSWER_TIMEOUT_MS = 3000;

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Where in the device's answer to a program the driver is. */
type Phase = 'idle' | 'stdout' | 'stderr';

export class MicroPythonReplSerialDriver implements HardwareTransportDriver {
  readonly kind = 'webserial-repl';
  readonly reportsProgramEnd = true;
  private readonly events = new DriverEvents();
  private readonly decoder = new TextDecoder();
  private api: SerialApi | null = null;
  private port: SerialPortLike | null = null;
  private writer: WritableStreamDefaultWriter<Uint8Array> | null = null;
  private reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  /** What the device sent outside of a program's output. */
  private buffer = '';
  private phase: Phase = 'idle';
  private sending = false;
  /** Set while the user stops the program, whose `KeyboardInterrupt` is no error to report. */
  private stopping = false;
  private bufferChanged: (() => void) | null = null;
  /** The module that only a supported firmware has, until the device was found to have it. */
  private firmwareModule: string | undefined;
  /** How to read the battery, unless the device couldn't. */
  private battery: TransportDescriptor['battery'];
  private batteryTimer: ReturnType<typeof setTimeout> | undefined;
  /** The reading of the battery after a program, which the next program waits for. */
  private batteryReading: Promise<void> = Promise.resolve();

  constructor(private readonly serial: () => SerialApi | undefined = browserSerial) {}

  async connect(descriptor: TransportDescriptor): Promise<void> {
    const serial = this.serial();
    if (!serial) throw new HardwareError('NOT_SUPPORTED');
    let port: SerialPortLike;
    try {
      port = await serial.requestPort({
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
    try {
      await port.open({ baudRate: descriptor.baudRate ?? 115200 });
    } catch (error) {
      // Browsers don't tell whether the port is in use or the user may not open it.
      throw new HardwareError('PORT_OPEN_FAILED', String(error));
    }
    const { readable, writable } = port;
    if (!readable || !writable) {
      await port.close().catch(() => undefined);
      throw new HardwareError('COMMUNICATION', 'The port has no streams.');
    }
    this.api = serial;
    this.port = port;
    this.firmwareModule = descriptor.firmwareModule;
    this.battery = descriptor.battery;
    this.writer = writable.getWriter();
    this.reader = readable.getReader();
    void this.readLoop(this.reader);
    serial.addEventListener('disconnect', this.onDisconnected);
  }

  isConnected(): boolean {
    return this.port !== null;
  }

  deviceName(): string | undefined {
    return undefined;
  }

  async flashAndRun(payload: FlashPayload, onProgress?: (fraction: number) => void): Promise<void> {
    if (!this.writer) throw new HardwareError('NOT_CONNECTED');
    if (this.sending) throw new HardwareError('BUSY');
    this.sending = true;
    clearTimeout(this.batteryTimer);
    try {
      await this.batteryReading;
      // Stop a running program and enter the raw REPL.
      await this.stop();
      this.buffer = '';
      await this.write(new Uint8Array([CTRL_A]));
      await this.waitFor(RAW_REPL_BANNER);
      await this.waitFor('>');
      await this.checkFirmware();
      await this.readBattery();
      const source = payloadBytes(payload);
      for (let offset = 0; offset < source.length; offset += CHUNK_SIZE) {
        await this.write(source.subarray(offset, offset + CHUNK_SIZE));
        onProgress?.(Math.min(1, (offset + CHUNK_SIZE) / source.length));
        await wait(CHUNK_PAUSE_MS);
      }
      this.buffer = '';
      await this.write(new Uint8Array([CTRL_D]));
      // The REPL accepts the program with `OK`; its output follows.
      await this.waitFor('OK');
      const rest = this.buffer.slice(this.buffer.indexOf('OK') + 2);
      this.buffer = '';
      this.phase = 'stdout';
      this.events.emit({ kind: 'running', running: true });
      this.onProgramOutput(rest);
    } finally {
      this.sending = false;
    }
  }

  async interrupt(): Promise<void> {
    if (!this.writer) throw new HardwareError('NOT_CONNECTED');
    try {
      await this.stop();
    } catch (error) {
      throw new HardwareError('STOP_FAILED', String(error));
    }
  }

  async disconnect(): Promise<void> {
    const { port, reader, writer } = this;
    this.forget();
    // Without these locks released, the port can't be closed, and so not be opened again.
    await reader?.cancel().catch(() => undefined);
    reader?.releaseLock();
    writer?.releaseLock();
    // Closing fails if the device is gone.
    await port?.close().catch(() => undefined);
  }

  onEvent(listener: DriverEventListener): () => void {
    return this.events.subscribe(listener);
  }

  /** Fails with `CAPABILITIES` if the firmware lacks the module that programs need. */
  private async checkFirmware(): Promise<void> {
    if (!this.firmwareModule) return;
    const { errors } = await this.evaluate(`import ${this.firmwareModule}`);
    if (errors) throw new HardwareError('CAPABILITIES', errors);
    this.firmwareModule = undefined;
  }

  /** Reports the battery's voltage, if the device can read it. */
  private async readBattery(): Promise<void> {
    if (!this.battery) return;
    const { type, millivolts } = this.battery;
    const { output } = await this.evaluate(`print(${millivolts})`);
    const volts = Number(output) / 1000;
    if (volts > 0) this.events.emit({ kind: 'batteryVoltage', volts, type });
    else this.battery = undefined;
  }

  /** Reads the battery some time after a program, unless the next one is sent before. */
  private scheduleBatteryReading(): void {
    clearTimeout(this.batteryTimer);
    if (!this.battery) return;
    this.batteryTimer = setTimeout(() => {
      // The next program may have ended the last one.
      if (this.sending || this.phase !== 'idle') return;
      // Without an answer, the battery stays as it was.
      this.batteryReading = this.readBattery().catch(() => undefined);
    }, BATTERY_DELAY_MS);
  }

  /** Runs a short source in the raw REPL; returns its output and its errors. */
  private async evaluate(source: string): Promise<{ output: string; errors: string }> {
    this.buffer = '';
    await this.write(new TextEncoder().encode(source));
    await this.write(new Uint8Array([CTRL_D]));
    // The answer is `OK`, the output and the errors, each ending with Ctrl-D, then the prompt.
    await this.waitFor(`${END_OF_SECTION}>`);
    const [output, errors] = this.buffer.split(END_OF_SECTION);
    return { output: output.slice(output.indexOf('OK') + 2).trim(), errors };
  }

  /** Interrupts a running program, twice, as some programs catch the first. */
  private async stop(): Promise<void> {
    if (this.phase !== 'idle') this.stopping = true;
    await this.write(new Uint8Array([CTRL_C, CTRL_C]));
    await wait(100);
    // A program that hasn't ended yet counts as ended, so that the REPL's answers are read again.
    if (this.phase !== 'idle') {
      this.phase = 'idle';
      this.stopping = false;
      this.events.emit({ kind: 'running', running: false });
    }
  }

  private async write(bytes: Uint8Array): Promise<void> {
    if (!this.writer) throw new HardwareError('NOT_CONNECTED');
    try {
      await this.writer.write(bytes);
    } catch (error) {
      throw new HardwareError('COMMUNICATION', String(error));
    }
  }

  private async readLoop(reader: ReadableStreamDefaultReader<Uint8Array>): Promise<void> {
    const maxIdleBuffer = 65_536;
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        const text = this.decoder.decode(value, { stream: true });
        if (this.phase === 'idle') {
          this.buffer += text;
          if (this.buffer.length > maxIdleBuffer) {
            this.buffer = this.buffer.slice(-maxIdleBuffer);
          }
          this.bufferChanged?.();
        } else {
          this.onProgramOutput(text);
        }
      }
    } catch {
      // Reading fails when the device is unplugged.
    }
    if (this.port) this.lost();
  }

  /** The program's output, then its errors, each ending with Ctrl-D, then the prompt. */
  private onProgramOutput(text: string): void {
    let start = 0;
    for (let i = 0; i <= text.length; i++) {
      const end = i === text.length;
      if (!end && text[i] !== END_OF_SECTION) continue;
      const part = text.slice(start, i);
      start = i + 1;
      if (part && !(this.phase === 'stderr' && this.stopping)) {
        this.events.emit({ kind: 'output', text: part });
      }
      if (end) break;
      if (this.phase === 'stdout') {
        this.phase = 'stderr';
      } else if (this.phase === 'stderr') {
        // The program ended; the REPL shows its prompt again.
        this.phase = 'idle';
        this.stopping = false;
        this.buffer = text.slice(start);
        this.events.emit({ kind: 'running', running: false });
        this.scheduleBatteryReading();
        return;
      }
    }
  }

  /** Waits until the device has sent `text`. */
  private waitFor(text: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.bufferChanged = null;
        reject(new HardwareError('COMMUNICATION', `The device did not answer with "${text}".`));
      }, ANSWER_TIMEOUT_MS);
      const check = () => {
        if (!this.buffer.includes(text)) return;
        clearTimeout(timer);
        this.bufferChanged = null;
        resolve();
      };
      this.bufferChanged = check;
      check();
    });
  }

  private readonly onDisconnected = (event: Event): void => {
    if (this.port && Object.is(event.target, this.port)) this.lost();
  };

  private lost(): void {
    void this.disconnect();
    this.events.emit({ kind: 'disconnected' });
  }

  private forget(): void {
    clearTimeout(this.batteryTimer);
    this.api?.removeEventListener('disconnect', this.onDisconnected);
    this.api = null;
    this.port = null;
    this.writer = null;
    this.reader = null;
    this.phase = 'idle';
    this.buffer = '';
  }
}
