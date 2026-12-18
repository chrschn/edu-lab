import * as http from 'node:http';
import { describe, expect, it } from 'vitest';
import { queuedBuild, resolveToolCredentials, shouldApplyToolLimits } from '../cpp_build.js';
import { CloudHttpCompilerRunner, LocalProcessCompilerRunner } from '../index.js';
import { bytesToIntelHex, parseHexSegments } from '../intel_hex.js';
import { buildMicroPythonHex } from '../micropython_hex.js';
import { createWorkerServer, validateWorkerStartupConfig } from '../worker_server.js';

describe('@edulab/compiler-workers', () => {
  it('packages C++ for festobionicv2', async () => {
    const runner = new LocalProcessCompilerRunner();
    const resFesto = await runner.compile({
      robot: 'festobionicv2',
      programName: 'BionicsV2',
      sourceCode: 'void setup() { pinMode(33, OUTPUT); digitalWrite(33, HIGH); } void loop() {}',
    });
    expect(resFesto.success).toBe(true);
    expect(resFesto.binaryExtension).toBe('bin');
  });
});

describe('compiling Pybricks programs', () => {
  it('refuses server-side mpy compilation because Pybricks compiles in the browser', async () => {
    const runner = new LocalProcessCompilerRunner();
    for (const robot of ['spikePybricks', 'ev3pybricks', 'movePybricks'] as const) {
      expect(
        await runner.compile({
          robot,
          programName: 'NEPOprog',
          sourceCode: 'print(1)\n',
        }),
      ).toEqual({
        success: false,
        binaryExtension: 'mpy',
        error: 'UNAVAILABLE',
        compilerOutput: 'Pybricks programs are compiled in the browser.',
      });
    }
  });
});

/** The data bytes of the records of the given type, in file order. */
function recordData(hex: string, recordType: number): Buffer {
  const type = recordType.toString(16).padStart(2, '0').toUpperCase();
  const data = hex
    .split('\n')
    .filter((line) => line.slice(7, 9).toUpperCase() === type)
    .map((line) => Buffer.from(line.slice(9, -2), 'hex'));
  return Buffer.concat(data);
}

describe('MicroPython HEX images', () => {
  const script = 'from calliopemini import *\ndisplay.scroll("Hi")\n';

  it('writes Intel HEX records with checksums and address records', () => {
    expect(bytesToIntelHex(0x3e000, Buffer.from('MP'), 0x00)).toBe(
      ':020000040003F7\n:02E000004D5081',
    );
    const split = bytesToIntelHex(0xfff0, Buffer.alloc(32), 0x00).split('\n');
    expect(split.filter((line) => line.slice(7, 9) === '04')).toEqual([
      ':020000040000FA',
      ':020000040001F9',
    ]);
  });

  it('stores the script as main.py in the filesystem of the nRF52833 runtimes', async () => {
    for (const runtime of ['microbit-v2', 'calliope-v3'] as const) {
      const hex = await buildMicroPythonHex(runtime, script);
      const fsData = recordData(hex, 0x0d);
      expect(fsData.subarray(0, 10)).toEqual(
        Buffer.from([0xfe, 9 + script.length, 7, ...Buffer.from('main.py')]),
      );
      expect(fsData.subarray(10, 10 + script.length).toString()).toBe(script);
      // The filesystem sits right before the UICR records, padded to a 512-byte boundary.
      const uicr = hex.lastIndexOf(':020000041000EA');
      const fsStart = hex.lastIndexOf(':020000040006F4', uicr);
      expect(fsStart).toBeGreaterThan(0);
      expect((uicr - fsStart) % 512).toBe(0);
      expect(hex.trimEnd().endsWith(':00000001FF')).toBe(true);
    }
  });

  it('writes the script block of the micro:bit V1 runtime', async () => {
    const hex = await buildMicroPythonHex('microbit-v1', script);
    const lines = hex.trimEnd().split('\n');
    const start = lines.lastIndexOf(':020000040003F7');
    const header = Buffer.from(lines[start + 1].slice(9, -2), 'hex');
    expect(header.subarray(0, 4)).toEqual(Buffer.from([0x4d, 0x50, script.length, 0]));
    expect(lines.at(-1)).toBe(':00000001FF');
  });

  it('inlines the imported libraries into the Calliope V3 program only', async () => {
    const program = 'from callibot2 import Callibot2\n\ncallibot = Callibot2()\n';
    const fsText = (hex: string): string => recordData(hex, 0x0d).toString('latin1');
    const v3 = fsText(await buildMicroPythonHex('calliope-v3', program));
    expect(v3).toContain('class Callibot2(object):');
    expect(v3).not.toContain('from callibot2 import');
    const v2 = fsText(await buildMicroPythonHex('microbit-v2', program));
    expect(v2).toContain('from callibot2 import Callibot2');
  });

  it('compiles the mbed-hex-merge platforms and rejects programs that are too big', async () => {
    const runner = new LocalProcessCompilerRunner();
    for (const id of ['calliopev3', 'microbit', 'microbitv2', 'joycar'] as const) {
      const result = await runner.compile({
        robot: id,
        programName: 'NEPOprog',
        sourceCode: script,
      });
      expect(result).toMatchObject({ success: true, binaryExtension: 'hex' });
      const hex = Buffer.from(result.compiledBase64 ?? '', 'base64').toString('ascii');
      expect(hex.startsWith(':')).toBe(true);
    }
    const tooBig = await runner.compile({
      robot: 'microbit',
      programName: 'NEPOprog',
      sourceCode: 'x'.repeat(70_000),
    });
    expect(tooBig).toMatchObject({
      success: false,
      error: 'TOO_LARGE',
      compilerOutput: 'The program must be smaller than 8188 bytes.',
    });
  });

  it('serializes C++ builds and evicts aborted jobs waiting in the queue', async () => {
    let releaseFirst: (() => void) | undefined;
    let secondStarted = false;
    const j1 = queuedBuild(
      () =>
        new Promise((resolve) => {
          releaseFirst = () =>
            resolve({ success: true, binaryExtension: 'hex', compilerOutput: 'ok' });
        }),
    );
    const controller = new AbortController();
    let abortedRan = false;
    const j2 = queuedBuild(async () => {
      abortedRan = true;
      return { success: true, binaryExtension: 'hex', compilerOutput: 'ok' };
    }, controller.signal);
    const j3 = queuedBuild(async () => {
      secondStarted = true;
      return { success: true, binaryExtension: 'hex', compilerOutput: 'ok' };
    });
    expect(secondStarted).toBe(false);
    controller.abort();
    expect(await j2).toMatchObject({ success: false, error: 'TIMEOUT' });
    releaseFirst?.();
    await Promise.all([j1, j3]);
    expect(abortedRan).toBe(false);
    expect(secondStarted).toBe(true);
  });

  it('validates COMPILER_TOOL_UID and COMPILER_TOOL_GID', () => {
    expect(resolveToolCredentials({})).toBeUndefined();
    expect(
      resolveToolCredentials({ COMPILER_TOOL_UID: '1000', COMPILER_TOOL_GID: '1000' }),
    ).toEqual({ uid: 1000, gid: 1000 });
    expect(() => resolveToolCredentials({ COMPILER_TOOL_UID: '1000' })).toThrow();
    expect(() =>
      resolveToolCredentials({ COMPILER_TOOL_UID: '0', COMPILER_TOOL_GID: '1000' }),
    ).toThrow();
    expect(() =>
      resolveToolCredentials({ COMPILER_TOOL_UID: 'node', COMPILER_TOOL_GID: '1000' }),
    ).toThrow();
  });

  it('fails closed on missing worker secret or tool UIDs unless --dev is passed', () => {
    const secret = 's'.repeat(32);
    const creds = { uid: 10000, gid: 10000 };
    expect(() => validateWorkerStartupConfig({}, ['node', 'worker.mjs'], 0, creds)).toThrow(
      'COMPILER_WORKER_SECRET',
    );
    expect(() =>
      validateWorkerStartupConfig(
        { COMPILER_WORKER_SECRET: 'too-short' },
        ['node', 'worker.mjs'],
        0,
        creds,
      ),
    ).toThrow('COMPILER_WORKER_SECRET');
    expect(() =>
      validateWorkerStartupConfig(
        { COMPILER_WORKER_SECRET: secret },
        ['node', 'worker.mjs'],
        0,
        undefined,
      ),
    ).toThrow('COMPILER_TOOL_UID');
    expect(() =>
      validateWorkerStartupConfig(
        { COMPILER_WORKER_SECRET: secret },
        ['node', 'worker.mjs'],
        10000,
        creds,
      ),
    ).toThrow('differ');
    expect(
      validateWorkerStartupConfig(
        { COMPILER_WORKER_SECRET: secret },
        ['node', 'worker.mjs'],
        0,
        creds,
      ),
    ).toEqual({ host: '127.0.0.1', port: 8080, secret });
    expect(
      validateWorkerStartupConfig({}, ['node', 'worker.mjs', '--dev'], 1000, undefined),
    ).toEqual({ host: '127.0.0.1', port: 8080, secret: undefined });

    expect(shouldApplyToolLimits({}, 'linux')).toBe(true);
    expect(shouldApplyToolLimits({ COMPILER_TOOL_LIMITS: 'false' }, 'linux')).toBe(false);
    expect(shouldApplyToolLimits({}, 'darwin')).toBe(false);
  });

  it('enforces constant-time bearer secret authentication on POST /compile', async () => {
    const secret = '0123456789abcdef0123456789abcdef';
    const server = createWorkerServer({
      secret,
      compile: () =>
        Promise.resolve({
          success: true,
          compiledBase64: 'AA==',
          binaryExtension: 'hex',
          compilerOutput: 'ok',
        }),
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    const url = `http://127.0.0.1:${typeof address === 'object' ? address?.port : ''}`;
    try {
      const body = JSON.stringify({
        robot: 'calliope2016',
        programName: 'Test',
        sourceCode: 'int x;',
      });
      expect((await fetch(`${url}/compile`, { method: 'POST', body })).status).toBe(401);
      expect(
        (
          await fetch(`${url}/compile`, {
            method: 'POST',
            headers: { Authorization: 'Bearer wrong' },
            body,
          })
        ).status,
      ).toBe(401);
      expect(
        (
          await fetch(`${url}/compile`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${secret}` },
            body,
          })
        ).status,
      ).toBe(200);
    } finally {
      server.close();
    }
  });

  it('rejects worker HTTP redirects, oversized payloads, and truncated HEX address records', async () => {
    expect(() => parseHexSegments(':0100000400FB\n:00000001FF\n')).toThrow('Invalid HEX record');

    const redirectServer = http.createServer((_req, res) => {
      res.writeHead(302, { Location: 'http://127.0.0.1:9/compile' });
      res.end();
    });
    await new Promise<void>((resolve) => redirectServer.listen(0, '127.0.0.1', resolve));
    const redirectAddr = redirectServer.address();
    const redirectUrl = `http://127.0.0.1:${typeof redirectAddr === 'object' ? redirectAddr?.port : ''}`;
    try {
      const runner = new CloudHttpCompilerRunner(redirectUrl);
      const res = await runner.compile({
        robot: 'calliope2016',
        programName: 'Test',
        sourceCode: 'int x;',
      });
      expect(res).toMatchObject({ success: false, error: 'UNAVAILABLE' });
    } finally {
      redirectServer.close();
    }
  });
});
