import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { LocalProcessCompilerRunner } from '../index.js';
import { bytesToIntelHex } from '../intel_hex.js';
import { buildMicroPythonHex } from '../micropython_hex.js';
import { queuedBuild, resolveToolCredentials } from '../cpp_build.js';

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

/** A stand-in for `mpy-cross-v6`: a shell script with the given body. */
async function fakeCompiler(body: string): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'edu-fake-mpy-'));
  const file = path.join(dir, 'mpy-cross-v6');
  await fs.writeFile(file, `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  return file;
}

describe('compiling Pybricks programs', () => {
  const job = {
    robot: 'spikePybricks' as const,
    programName: 'NEPOprog',
    sourceCode: 'print(1)\n',
  };

  it('returns the .mpy file that mpy-cross writes, as the main module', async () => {
    // Arguments: -s __main__.py -o <out> <source>
    const compiler = await fakeCompiler('[ "$2" = __main__.py ] && printf \'M\\006\' > "$4"');
    const result = await new LocalProcessCompilerRunner({ mpyCross: compiler }).compile(job);
    expect(result).toMatchObject({ success: true, binaryExtension: 'mpy' });
    expect(Buffer.from(result.compiledBase64 ?? '', 'base64')).toEqual(Buffer.from([0x4d, 6]));
  });

  it("fails with the compiler's errors, or if it isn't installed", async () => {
    const compiler = await fakeCompiler('echo "SyntaxError: invalid syntax" >&2; exit 1');
    expect(await new LocalProcessCompilerRunner({ mpyCross: compiler }).compile(job)).toEqual({
      success: false,
      binaryExtension: 'mpy',
      error: 'FAILED',
      compilerOutput: 'SyntaxError: invalid syntax',
    });
    const missing = await new LocalProcessCompilerRunner({
      mpyCross: '/nonexistent/mpy-cross-v6',
    }).compile(job);
    expect(missing).toMatchObject({
      success: false,
      error: 'UNAVAILABLE',
      compilerOutput: 'The compiler is not installed.',
    });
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
});
