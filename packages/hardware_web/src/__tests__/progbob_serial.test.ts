import type { TransportDescriptor } from '@edulab/protocol';
import { describe, expect, it } from 'vitest';
import type { FlashPayload, SerialApi, SerialPortLike } from '../index.js';
import {
  encodeStk500v2Message,
  HardwareError,
  ProgbobSerialDriver,
  Stk500v2Decoder,
  WebHardwareConnectionManager,
} from '../index.js';

const TRANSPORT: TransportDescriptor = {
  kind: 'webserial-progbob',
  labelI18nKey: 'TRANSPORT_WEBSERIAL_PROGBOB',
  usbFilters: [{ vendorId: 0x16c0, productId: 0x0933 }],
  isp: { signatures: [[0x1e, 0x95, 0x16]], pageSize: 128, flashBytes: 32_768 },
};

/** A ProgBob with an ATmega328PB plugged in, which answers in STK500v2. */
class FakeProgbob implements SerialPortLike, SerialApi {
  readonly flash = new Uint8Array(32_768).fill(0x55);
  readable: ReadableStream<Uint8Array> | null = null;
  writable: WritableStream<Uint8Array> | null = null;
  readonly commands: string[] = [];
  signature = [0x1e, 0x95, 0x16];
  /** Whether the robot is switched on and plugged in. */
  targetPowered = true;
  /** Whether it writes the pages wrongly. */
  broken = false;
  closed = true;
  inProgmode = false;
  private readonly decoder = new Stk500v2Decoder();
  private address = 0;
  private controller: ReadableStreamDefaultController<Uint8Array> | null = null;

  requestPort(): Promise<SerialPortLike> {
    return Promise.resolve(this);
  }
  addEventListener(): void {}
  removeEventListener(): void {}
  open(): Promise<void> {
    this.closed = false;
    this.readable = new ReadableStream({ start: (c) => void (this.controller = c) });
    this.writable = new WritableStream({ write: (bytes) => this.receive(bytes) });
    return Promise.resolve();
  }
  close(): Promise<void> {
    if (this.readable?.locked || this.writable?.locked) {
      return Promise.reject(new TypeError('The streams are locked.'));
    }
    this.closed = true;
    return Promise.resolve();
  }
  setSignals(): Promise<void> {
    return Promise.resolve();
  }

  private receive(bytes: Uint8Array): void {
    for (const { sequence, body } of this.decoder.push(bytes)) {
      const answer = this.execute(Array.from(body));
      this.controller?.enqueue(encodeStk500v2Message(sequence, new Uint8Array(answer)));
    }
  }

  private execute(body: number[]): number[] {
    const [command] = body;
    const ok = (...data: number[]) => [command, 0x00, ...data];
    switch (command) {
      case 0x01:
        return ok(8, ...new TextEncoder().encode('AVRISP_2'));
      case 0x10:
        if (!this.targetPowered) return [command, 0x80];
        this.inProgmode = true;
        this.commands.push('enter');
        return ok();
      case 0x11:
        this.inProgmode = false;
        this.commands.push('leave');
        return ok();
      case 0x1b:
        return ok(this.signature[body[4]], 0x00);
      case 0x12:
        this.flash.fill(0xff);
        this.commands.push('erase');
        return ok();
      case 0x06:
        this.address = ((body[3] << 8) | body[4]) * 2;
        return ok();
      case 0x13: {
        const length = (body[1] << 8) | body[2];
        const data = body.slice(10, 10 + length).map((b) => (this.broken ? b ^ 1 : b));
        this.flash.set(data, this.address);
        this.commands.push(`write ${this.address}`);
        this.address += length;
        return ok();
      }
      case 0x14: {
        const length = (body[1] << 8) | body[2];
        const data = Array.from(this.flash.subarray(this.address, this.address + length));
        this.address += length;
        return ok(...data, 0x00);
      }
      default:
        return [command, 0xc0];
    }
  }
}

/** A HEX file with `bytes` from address 0, behind the ROB3RTA's marker records. */
function hexProgram(bytes: number[]): string {
  const lines = [':02000002BE330B', ':020000020000FC'];
  for (let offset = 0; offset < bytes.length; offset += 16) {
    const data = bytes.slice(offset, offset + 16);
    const record = [data.length, offset >> 8, offset & 0xff, 0, ...data];
    const checksum = (0x100 - (record.reduce((a, b) => a + b, 0) & 0xff)) & 0xff;
    lines.push(`:${[...record, checksum].map((b) => b.toString(16).padStart(2, '0')).join('')}`);
  }
  lines.push(':00000001FF');
  return lines.join('\r\n');
}

const PROGRAM = Array.from({ length: 300 }, (_, i) => (i * 7) & 0xff);
const payload = (bytes = PROGRAM): FlashPayload => ({
  programName: 'NEPOprog',
  compiledBase64: btoa(hexProgram(bytes)),
  binaryExtension: 'hex',
});

async function connected(robot = new FakeProgbob()) {
  const driver = new ProgbobSerialDriver(() => robot);
  await driver.connect(TRANSPORT);
  return { robot, driver };
}

/** The code of the hardware error that `promise` rejects with. */
async function errorCode(promise: Promise<unknown>): Promise<HardwareError['code'] | undefined> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof HardwareError) return error.code;
  }
  return undefined;
}

describe('STK500v2 messages', () => {
  it('are framed with an XOR checksum and found among other bytes', () => {
    const message = encodeStk500v2Message(7, new Uint8Array([0x01]));
    expect(Array.from(message)).toEqual([0x1b, 7, 0, 1, 0x0e, 0x01, 0x1b ^ 7 ^ 1 ^ 0x0e ^ 1]);
    const decoder = new Stk500v2Decoder();
    expect(decoder.push([0x00, 0x1b, 0x99, ...message.subarray(0, 3)])).toEqual([]);
    expect(decoder.push(message.subarray(3))).toEqual([
      { sequence: 7, body: new Uint8Array([0x01]) },
    ]);
  });

  it('with a wrong checksum are dropped', () => {
    const message = encodeStk500v2Message(1, new Uint8Array([0x01, 0x00]));
    message[message.length - 1] ^= 0xff;
    expect(new Stk500v2Decoder().push(message)).toEqual([]);
  });
});

describe('ProgbobSerialDriver', () => {
  it('erases, writes and verifies the program, then lets the robot run it', async () => {
    const { robot, driver } = await connected();
    const progress: number[] = [];
    await driver.flashAndRun(payload(), (fraction) => progress.push(fraction));
    expect(Array.from(robot.flash.subarray(0, PROGRAM.length))).toEqual(PROGRAM);
    // The rest of the last page is erased.
    expect(robot.flash[383]).toBe(0xff);
    expect(robot.commands).toEqual([
      'enter',
      'erase',
      'write 0',
      'write 128',
      'write 256',
      'leave',
    ]);
    expect(progress.at(-1)).toBe(1);
    expect(robot.inProgmode).toBe(false);
    expect(robot.closed).toBe(true);
  });

  it('flashes again over the same connection', async () => {
    const { robot, driver } = await connected();
    await driver.flashAndRun(payload());
    await driver.flashAndRun(payload([1, 2, 3, 4]));
    expect(Array.from(robot.flash.subarray(0, 6))).toEqual([1, 2, 3, 4, 0xff, 0xff]);
  });

  it('says when the robot does not answer the programmer', async () => {
    const robot = new FakeProgbob();
    robot.targetPowered = false;
    const { driver } = await connected(robot);
    expect(await errorCode(driver.flashAndRun(payload()))).toBe('TARGET_NOT_RESPONDING');
    expect(robot.closed).toBe(true);
  });

  it('flashes no other chip, and leaves its program running', async () => {
    const robot = new FakeProgbob();
    robot.signature = [0x1e, 0x93, 0x0a];
    const { driver } = await connected(robot);
    expect(await errorCode(driver.flashAndRun(payload()))).toBe('WRONG_TARGET');
    expect(robot.commands).toEqual(['enter', 'leave']);
    expect(robot.flash[0]).toBe(0x55);
  });

  it('flashes any variant of the chip, in its page size', async () => {
    const robot = new FakeProgbob();
    robot.signature = [0x1e, 0x93, 0x0f];
    const driver = new ProgbobSerialDriver(() => robot);
    await driver.connect({
      ...TRANSPORT,
      isp: {
        signatures: [
          [0x1e, 0x93, 0x0a],
          [0x1e, 0x93, 0x0f],
        ],
        pageSize: 64,
        flashBytes: 8192,
      },
    });
    await driver.flashAndRun(payload());
    expect(Array.from(robot.flash.subarray(0, PROGRAM.length))).toEqual(PROGRAM);
    expect(robot.commands.filter((command) => command.startsWith('write'))).toHaveLength(5);
  });

  it('reports a flash that differs from the program', async () => {
    const robot = new FakeProgbob();
    robot.broken = true;
    const { driver } = await connected(robot);
    expect(await errorCode(driver.flashAndRun(payload()))).toBe('FLASH_FAILED');
    expect(robot.inProgmode).toBe(false);
  });

  it('refuses programs larger than the flash', async () => {
    const { robot, driver } = await connected();
    const tooLarge = new Array<number>(32_769).fill(0);
    expect(await errorCode(driver.flashAndRun(payload(tooLarge)))).toBe('PROGRAM_TOO_LARGE');
    expect(robot.commands).toEqual([]);
  });

  it('is the driver of robots whose chip is known', () => {
    const manager = new WebHardwareConnectionManager(() => ({
      webusb: false,
      webhid: false,
      webserial: true,
      webbluetooth: false,
      webaudio: false,
    }));
    expect(manager.pickTransport([TRANSPORT])).toBe(TRANSPORT);
    expect(manager.createDriver('webserial-progbob')).toBeInstanceOf(ProgbobSerialDriver);
    const { isp: _, ...unknown } = TRANSPORT;
    expect(manager.pickTransport([unknown])).toBeUndefined();
  });
});
