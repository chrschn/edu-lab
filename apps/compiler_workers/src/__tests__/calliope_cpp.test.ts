import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import type { RobotId } from '@edulab/protocol';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { compileCalliopeCpp } from '../calliope_cpp.js';
import { queuedBuild } from '../cpp_build.js';
import { CloudHttpCompilerRunner, LocalProcessCompilerRunner } from '../index.js';
import { parseHexSegments } from '../intel_hex.js';
import { createWorkerServer } from '../worker_server.js';
import { TEST_COMPILER } from './test_compiler.js';

const BLINK = `#include "MicroBit.h"
#include "NEPODefs.h"
MicroBit _uBit;
int main()
{
    _uBit.init();
    _uBit.display.scroll(ManagedString("Hi"));
    release_fiber();
}
`;

const job = (robot: RobotId, sourceCode = BLINK) => ({
  robot,
  programName: 'NEPOprog',
  sourceCode,
});

const toolDirs: string[] = [];

/** A folder with a stand-in for `arm-none-eabi-g++` and a minimal unpacked library folder. */
async function fakeToolchain(body: string): Promise<void> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'edu-fake-gcc-'));
  toolDirs.push(dir);
  await fs.writeFile(path.join(dir, 'arm-none-eabi-g++'), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  await fs.mkdir(path.join(dir, 'sdk', 'calliope', 'sdk2017'), { recursive: true });
  vi.stubEnv('ARM_GCC_BIN_DIR', dir);
  vi.stubEnv('EDU_LAB_SDK_DIR', path.join(dir, 'sdk'));
}

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  for (const dir of toolDirs.splice(0)) await fs.rm(dir, { recursive: true });
});

describe('compiling C++ for the Calliope', () => {
  it('reports a missing compiler instead of pretending to compile', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'edu-fake-calliope-sdk-'));
    toolDirs.push(dir);
    await fs.mkdir(path.join(dir, 'calliope', 'sdk2017'), { recursive: true });
    vi.stubEnv('EDU_LAB_SDK_DIR', dir);
    vi.stubEnv('ARM_GCC_BIN_DIR', '/nonexistent');
    const result = await new LocalProcessCompilerRunner({ compileCpp: true }).compile(
      job('calliope2017NoBlue'),
    );
    expect(result).toMatchObject({ success: false, error: 'UNAVAILABLE' });
    expect(result.compiledBase64).toBeUndefined();
  });

  it('reports missing libraries instead of crashing', async () => {
    vi.stubEnv('EDU_LAB_SDK_DIR', '/nonexistent');
    const result = await compileCalliopeCpp('calliope2017NoBlue', BLINK);
    expect(result).toMatchObject({ success: false, error: 'UNAVAILABLE' });
    expect(result.compilerOutput).toContain('pack_calliope_sdk.sh');
  });

  it("gives the compiler none of the server's environment and no path from the program", async () => {
    vi.stubEnv('DATABASE_URL', 'secret');
    await fakeToolchain('env | cut -d= -f1 | sort >&2; ls >&2; exit 1');
    const result = await new LocalProcessCompilerRunner({ compileCpp: true }).compile({
      ...job('calliope2017NoBlue'),
      programName: '../../evil',
    });
    expect(result).toMatchObject({ success: false, error: 'FAILED' });
    expect(result.compilerOutput).not.toContain('DATABASE_URL');
    expect(result.compilerOutput.trim().split('\n').at(-1)).toBe('program.cpp');
  });

  it('limits what it keeps of the output', async () => {
    await fakeToolchain('head -c 1000000 /dev/zero | tr "\\0" x; exit 1');
    const { compilerOutput } = await compileCalliopeCpp('calliope2017NoBlue', BLINK);
    expect(compilerOutput.length).toBeLessThanOrEqual(20_000);
  });

  it('tells programs that are too large from those with errors', async () => {
    await fakeToolchain('echo "region \\`RAM\' overflowed by 12 bytes" >&2; exit 1');
    expect(await compileCalliopeCpp('calliope2017NoBlue', BLINK)).toMatchObject({
      error: 'TOO_LARGE',
    });
  });

  it('refuses C++ programs by default unless explicitly opted in', async () => {
    const runner = new LocalProcessCompilerRunner();
    expect(await runner.compile(job('calliope2016'))).toMatchObject({
      success: false,
      error: 'UNAVAILABLE',
    });
  });
});

describe('compiler worker', () => {
  it('compiles the jobs of the server and rejects other requests', async () => {
    const compiled: string[] = [];
    let workerAborted = false;
    let notifyHoldStarted: (() => void) | undefined;
    const holdStarted = new Promise<void>((resolve) => {
      notifyHoldStarted = resolve;
    });
    const server = createWorkerServer((robot, sourceCode, signal) =>
      queuedBuild(async () => {
        if (sourceCode === 'hold') {
          notifyHoldStarted?.();
          await new Promise<void>((resolve) => {
            signal?.addEventListener('abort', () => {
              workerAborted = true;
              resolve();
            });
          });
          return {
            success: false,
            binaryExtension: 'hex',
            error: 'TIMEOUT',
            compilerOutput: 'Compilation cancelled.',
          };
        }
        compiled.push(`${robot}: ${sourceCode}`);
        return {
          success: true,
          compiledBase64: 'AA==',
          binaryExtension: 'hex',
          compilerOutput: 'ok',
        };
      }, signal),
    );
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    const url = `http://127.0.0.1:${typeof address === 'object' ? address?.port : ''}`;
    try {
      const runner = new CloudHttpCompilerRunner(`${url}/`);
      expect(await runner.compile(job('calliope2016', 'int x;'))).toMatchObject({ success: true });
      expect(compiled).toEqual(['calliope2016: int x;']);

      const disconnect = new AbortController();
      const pending = runner.compile(job('calliope2016', 'hold'), disconnect.signal);
      await holdStarted;
      disconnect.abort();
      await pending;
      await vi.waitFor(() => expect(workerAborted).toBe(true));

      expect((await fetch(`${url}/health`)).status).toBe(200);
      expect((await fetch(`${url}/other`)).status).toBe(404);
      const post = (body: string) => fetch(`${url}/compile`, { method: 'POST', body });
      expect((await post('{')).status).toBe(400);
      expect((await post(JSON.stringify(job('calliope2016', 'x'.repeat(1_100_000))))).status).toBe(
        413,
      );
      expect(compiled).toHaveLength(1);
    } finally {
      server.close();
    }
  });

  it('reports a worker that cannot be reached or answers nonsense', async () => {
    const runner = new CloudHttpCompilerRunner('http://127.0.0.1:1');
    expect(await runner.compile(job('calliope2016'))).toMatchObject({
      success: false,
      error: 'UNAVAILABLE',
    });
    vi.stubGlobal('fetch', () => Promise.resolve(new Response('{"success":"yes"}')));
    expect(await runner.compile(job('calliope2016'))).toMatchObject({
      success: false,
      error: 'UNAVAILABLE',
    });
  });

  it('leaves programs that need no C++ compiler to the server itself', async () => {
    const runner = new CloudHttpCompilerRunner('http://127.0.0.1:1');
    expect(await runner.compile(job('calliopev3', 'print(1)\n'))).toMatchObject({ success: true });
  });
});

describe.skipIf(!TEST_COMPILER)('with the Arm toolchain', () => {
  it.each(['calliope2016', 'calliope2017', 'calliope2017NoBlue'] as const)(
    'builds an image of softdevice, program and bootloader settings for %s',
    async (robot) => {
      const result = await compileCalliopeCpp(robot, BLINK);
      expect(result).toMatchObject({ success: true, binaryExtension: 'hex' });
      const hex = Buffer.from(result.compiledBase64 ?? '', 'base64').toString('ascii');
      expect(hex.startsWith(':020000040000FA\n')).toBe(true);
      const starts = parseHexSegments(hex).map((s) => s.address);
      expect(starts).toEqual([0x0, 0x1000, 0x18000, 0x3c000, 0x3fc00, 0x10001014]);
    },
    60_000,
  );

  it('reports errors with their line, without paths of the server', async () => {
    const result = await compileCalliopeCpp('calliope2017NoBlue', 'int main() {\n  foo();\n}\n');
    expect(result).toMatchObject({ success: false, error: 'FAILED' });
    expect(result.compilerOutput).toMatch(/^program\.cpp:.*\nprogram\.cpp:2:3: error: 'foo'/);
    expect(result.compilerOutput).not.toContain(os.tmpdir());
  }, 60_000);

  it('reports programs that exceed the RAM or reach into the bootloader', async () => {
    const ram = BLINK.replace('int main()', 'volatile char big[9000];\nint main()');
    const inMain = (code: string) => code.replace('_uBit.init();', '_uBit.init(); big[0] = 1;');
    expect(await compileCalliopeCpp('calliope2017NoBlue', inMain(ram))).toMatchObject({
      error: 'TOO_LARGE',
    });
    // Fits into the linker script's flash region, but not below the bootloader.
    const flash = BLINK.replace(
      'int main()',
      'extern const char big[114000] = {1};\nint volatile i;\nint main()',
    ).replace('_uBit.init();', '_uBit.init(); i = big[i];');
    expect(await compileCalliopeCpp('calliope2017NoBlue', flash)).toMatchObject({
      error: 'TOO_LARGE',
    });
  }, 60_000);
});
