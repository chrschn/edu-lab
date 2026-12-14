/**
 * Flashes programs onto robots that the ProgBob programs over ISP (ROB3RTA, BOB3), with STK500v2
 * over USB serial. The robot runs its program once the programmer leaves ISP mode; it prints
 * nothing.
 */
import type { IspTarget, TransportDescriptor } from '@edulab/protocol';
import { hexBytes, hexFlashImage } from '../flash_image.js';
import type { Stk500v2Message } from '../stk500v2.js';
import {
  chipEraseIsp,
  encodeStk500v2Message,
  enterProgmodeIsp,
  leaveProgmodeIsp,
  loadAddress,
  programFlashIsp,
  readFlashIsp,
  readSignatureIsp,
  STK500V2_COMMAND,
  STK500V2_STATUS,
  Stk500v2Decoder,
} from '../stk500v2.js';
import { DriverEvents, HardwareError } from '../transport.js';
import type { DriverEventListener, FlashPayload, HardwareTransportDriver } from '../transport.js';
import { browserSerial } from '../web_serial.js';
import type { SerialApi, SerialPortLike } from '../web_serial.js';

/** A USB CDC device ignores the baud rate, but the port needs one. */
const BAUD_RATE = 115_200;
/** How often the programmer is asked to sign on, and how long each answer may take, in ms. */
const SIGN_ON_ATTEMPTS = 3;
const SIGN_ON_TIMEOUT_MS = 500;
/** How long the programmer may take to answer a command, in ms; the chip erase takes longest. */
const ANSWER_TIMEOUT_MS = 2000;
/** The flash read at once in the verification, in bytes. */
const READ_BLOCK = 256;

export class ProgbobSerialDriver implements HardwareTransportDriver {
  readonly kind = 'webserial-progbob';
  readonly reportsProgramEnd = false;
  private readonly events = new DriverEvents();
  private api: SerialApi | null = null;
  private port: SerialPortLike | null = null;
  private target: IspTarget | null = null;
  private flashing = false;
  private sequence = 0;
  /** The answers that arrived and nobody took yet, while the port is open. */
  private answers: Stk500v2Message[] = [];
  private answersChanged: (() => void) | null = null;

  constructor(private readonly serial: () => SerialApi | undefined = browserSerial) {}

  async connect(descriptor: TransportDescriptor): Promise<void> {
    const serial = this.serial();
    if (!serial) throw new HardwareError('NOT_SUPPORTED');
    if (!descriptor.isp) throw new HardwareError('NOT_SUPPORTED', 'The robot is unknown.');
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
    this.target = descriptor.isp;
    serial.addEventListener('disconnect', this.onDisconnected);
  }

  isConnected(): boolean {
    return this.port !== null;
  }

  deviceName(): string | undefined {
    return undefined;
  }

  async flashAndRun(payload: FlashPayload, onProgress?: (fraction: number) => void): Promise<void> {
    const { port, target } = this;
    if (!port || !target) throw new HardwareError('NOT_CONNECTED');
    if (this.flashing) throw new HardwareError('BUSY');
    const image = hexFlashImage(payload);
    if (image.length > target.flashBytes) throw new HardwareError('PROGRAM_TOO_LARGE');
    this.flashing = true;
    try {
      await this.withOpenPort(port, (send) => flash(send, target, image, onProgress));
    } finally {
      this.flashing = false;
    }
  }

  async disconnect(): Promise<void> {
    this.api?.removeEventListener('disconnect', this.onDisconnected);
    this.api = null;
    this.port = null;
    this.target = null;
  }

  onEvent(listener: DriverEventListener): () => void {
    return this.events.subscribe(listener);
  }

  /** Opens the port for `work`, which sends commands, and closes it afterwards. */
  private async withOpenPort(
    port: SerialPortLike,
    work: (send: Send) => Promise<void>,
  ): Promise<void> {
    try {
      await port.open({ baudRate: BAUD_RATE });
    } catch (error) {
      // Browsers don't tell whether the port is in use or the user may not open it.
      throw new HardwareError('PORT_OPEN_FAILED', String(error));
    }
    const reader = port.readable?.getReader();
    const writer = port.writable?.getWriter();
    try {
      if (!reader || !writer) throw new HardwareError('COMMUNICATION', 'The port has no streams.');
      void this.readLoop(reader);
      const send: Send = async (body, timeoutMs = ANSWER_TIMEOUT_MS) => {
        this.sequence = (this.sequence + 1) & 0xff;
        const sequence = this.sequence;
        await writer.write(encodeStk500v2Message(sequence, body));
        const answer = await this.answer(sequence, timeoutMs);
        if (answer[0] !== body[0]) {
          throw new HardwareError('COMMUNICATION', `Unexpected answer: ${hexBytes(answer)}.`);
        }
        return answer;
      };
      await work(send);
    } catch (error) {
      if (error instanceof HardwareError) throw error;
      throw new HardwareError('COMMUNICATION', String(error));
    } finally {
      // Without these locks released, the port can't be closed, and so not be opened again.
      await reader?.cancel().catch(() => undefined);
      reader?.releaseLock();
      writer?.releaseLock();
      // Closing fails if the programmer is gone.
      await port.close().catch(() => undefined);
      this.answers = [];
    }
  }

  /** The body of the answer with the sequence number; earlier answers are dropped. */
  private answer(sequence: number, timeoutMs: number): Promise<Uint8Array> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.answersChanged = null;
        reject(new HardwareError('COMMUNICATION', 'The programmer did not answer.'));
      }, timeoutMs);
      const check = () => {
        const index = this.answers.findIndex((a) => a.sequence === sequence);
        if (index < 0) return;
        clearTimeout(timer);
        this.answersChanged = null;
        const answer = this.answers.splice(0, index + 1).pop();
        if (answer) resolve(answer.body);
      };
      this.answersChanged = check;
      check();
    });
  }

  private async readLoop(reader: ReadableStreamDefaultReader<Uint8Array>): Promise<void> {
    const decoder = new Stk500v2Decoder();
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        this.answers.push(...decoder.push(value));
        this.answersChanged?.();
      }
    } catch {
      // Reading fails when the port is closed or the programmer unplugged.
    }
  }

  private readonly onDisconnected = (event: Event): void => {
    if (!this.port || !Object.is(event.target, this.port)) return;
    void this.disconnect();
    this.events.emit({ kind: 'disconnected' });
  };
}

/** Sends a command's body and returns the body of its answer. */
type Send = (body: Uint8Array, timeoutMs?: number) => Promise<Uint8Array>;

/** Erases the chip, writes `image` to its flash and reads it back. */
async function flash(
  send: Send,
  target: IspTarget,
  image: Uint8Array,
  onProgress?: (fraction: number) => void,
): Promise<void> {
  await signOn(send);
  const entered = await send(enterProgmodeIsp());
  if (entered[1] !== STK500V2_STATUS.OK) {
    throw new HardwareError('TARGET_NOT_RESPONDING', 'The chip did not enter ISP mode.');
  }
  try {
    const signature = new Uint8Array(3);
    for (let i = 0; i < 3; i++) signature[i] = (await okAnswer(send, readSignatureIsp(i)))[2];
    const known = target.signatures.some((variant) =>
      variant.every((byte, i) => byte === signature[i]),
    );
    if (!known) {
      // A chip without power or not plugged in reads all bits alike.
      const blank = signature.every((byte) => byte === 0) || signature.every((b) => b === 0xff);
      throw blank
        ? new HardwareError('TARGET_NOT_RESPONDING', `The signature reads ${hexBytes(signature)}.`)
        : new HardwareError('WRONG_TARGET', `The chip's signature is ${hexBytes(signature)}.`);
    }
    await okAnswer(send, chipEraseIsp());

    const pages = Math.ceil(image.length / target.pageSize);
    const padded = new Uint8Array(pages * target.pageSize).fill(0xff);
    padded.set(image);
    for (let page = 0; page < pages; page++) {
      const offset = page * target.pageSize;
      await okAnswer(send, loadAddress(offset >> 1));
      await okAnswer(send, programFlashIsp(padded.subarray(offset, offset + target.pageSize)));
      onProgress?.((page + 1) / pages / 2);
    }

    // The address moves on with each read.
    await okAnswer(send, loadAddress(0));
    for (let offset = 0; offset < image.length; offset += READ_BLOCK) {
      // The answer is the command, a status, the bytes and another status.
      const data = (await okAnswer(send, readFlashIsp(READ_BLOCK))).subarray(2, 2 + READ_BLOCK);
      const expected = image.subarray(offset, offset + READ_BLOCK);
      if (!expected.every((byte, i) => byte === data[i])) {
        throw new HardwareError('FLASH_FAILED', `The flash differs from the program at ${offset}.`);
      }
      onProgress?.(0.5 + Math.min(1, (offset + READ_BLOCK) / image.length) / 2);
    }
  } finally {
    // Leaving lets the robot run, also its old program after a failure; it fails if the
    // programmer is gone.
    await send(leaveProgmodeIsp()).catch(() => undefined);
  }
}

/** Asks the programmer to sign on until it does. */
async function signOn(send: Send): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      await okAnswer(send, new Uint8Array([STK500V2_COMMAND.SIGN_ON]), SIGN_ON_TIMEOUT_MS);
      return;
    } catch (error) {
      if (attempt === SIGN_ON_ATTEMPTS) throw error;
    }
  }
}

/** The answer to the command, which must report success. */
async function okAnswer(send: Send, body: Uint8Array, timeoutMs?: number): Promise<Uint8Array> {
  const answer = await send(body, timeoutMs);
  if (answer[1] !== STK500V2_STATUS.OK) {
    const status = answer[1] ?? 0;
    throw new HardwareError(
      'FLASH_FAILED',
      `Command ${body[0].toString(16)} failed with status ${status.toString(16)}.`,
    );
  }
  return answer;
}
