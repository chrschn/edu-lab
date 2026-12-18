/** Compiles Pybricks Python programs to `.mpy` bytecode with `mpy-cross`. */
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { getRequiredPlatformManifest } from '@edulab/platforms';
import type { CompileError, CompileResult, RobotId } from '@edulab/protocol';
import { runTool } from './run_tool.js';

const MPY_TIMEOUT_MS = 15_000;
const MAX_PARALLEL_MPY = 2;
const MAX_WAITING_MPY = 16;

let running = 0;
const waiting: Array<() => void> = [];

/** Whether the robot's programs are compiled with `mpy-cross`. */
export function compilesMpy(robot: RobotId): boolean {
  return getRequiredPlatformManifest(robot).compilerFamily === 'python-mpy';
}

/** Compiles a Pybricks program to `.mpy` bytecode, which the hub runs as its main module. */
export function compileMpy(
  sourceCode: string,
  mpyCross: string,
  signal?: AbortSignal,
): Promise<CompileResult> {
  return queuedMpy(() => buildMpy(sourceCode, mpyCross, signal), signal);
}

async function buildMpy(
  sourceCode: string,
  mpyCross: string,
  signal?: AbortSignal,
): Promise<CompileResult> {
  if (signal?.aborted) return failure('TIMEOUT', 'Compilation cancelled.');
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'edu-compile-mpy-'));
  try {
    // A fixed file name: the program's name must not become part of a path.
    const srcFile = path.join(tmpDir, 'program.py');
    const outFile = path.join(tmpDir, 'program.mpy');
    await fs.writeFile(srcFile, sourceCode, 'utf8');
    const { outcome, output } = await runTool(
      mpyCross,
      ['-s', '__main__.py', '-o', outFile, srcFile],
      {
        cwd: tmpDir,
        env: { PATH: process.env.PATH ?? '', LC_ALL: 'C', TMPDIR: tmpDir },
        timeoutMs: MPY_TIMEOUT_MS,
        signal,
      },
    );
    if (outcome === 'not-installed')
      return failure('UNAVAILABLE', 'The compiler is not installed.');
    if (outcome === 'timeout') return failure('TIMEOUT', output.trim() || 'Compilation cancelled.');
    if (outcome !== 'ok') return failure('FAILED', output.trim() || 'The compiler failed.');
    const mpy = await fs.readFile(outFile);
    return {
      success: true,
      compiledBase64: mpy.toString('base64'),
      binaryExtension: 'mpy',
      compilerOutput: `Compiled with ${mpyCross}.`,
    };
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
}

/** Runs `run` once fewer than `MAX_PARALLEL_MPY` others run; fails if too many wait or aborted. */
async function queuedMpy(
  run: () => Promise<CompileResult>,
  signal?: AbortSignal,
): Promise<CompileResult> {
  if (signal?.aborted) return failure('TIMEOUT', 'Compilation cancelled.');
  if (running >= MAX_PARALLEL_MPY) {
    if (waiting.length >= MAX_WAITING_MPY)
      return failure('BUSY', 'Too many programs are compiled.');
    const granted = await new Promise<boolean>((resolve) => {
      const start = () => {
        signal?.removeEventListener('abort', onAbort);
        resolve(true);
      };
      const onAbort = () => {
        const idx = waiting.indexOf(start);
        if (idx >= 0) waiting.splice(idx, 1);
        resolve(false);
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      waiting.push(start);
    });
    if (!granted) return failure('TIMEOUT', 'Compilation cancelled.');
  } else {
    running++;
  }
  try {
    return await run();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else running--;
  }
}

function failure(error: CompileError, compilerOutput: string): CompileResult {
  return { success: false, binaryExtension: 'mpy', error, compilerOutput };
}
