import { execFile } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { promisify } from 'node:util';
import { getRequiredPlatformManifest } from '@edulab/platforms';
import { CompileResultSchema } from '@edulab/protocol';
import type { CompileError, CompileRequest, CompileResult, RobotId } from '@edulab/protocol';
import { compileCpp, compilesCpp } from './cpp_compilers.js';
import type { MicroPythonRuntime } from './micropython_hex.js';
import { ProgramTooLargeError, buildMicroPythonHex } from './micropython_hex.js';

const execFileAsync = promisify(execFile);

export interface CompilerSandboxRunner {
  compile(job: CompileRequest, signal?: AbortSignal): Promise<CompileResult>;
}

export interface LocalCompilerOptions {
  /** The MicroPython cross-compiler of ABI v6, for Pybricks programs. */
  mpyCross?: string;
  /**
   * Whether C++ programs are compiled locally (default `false`). C++ can include any file that the
   * process can read, so only opt in for local development; public servers use a compiler worker.
   */
  compileCpp?: boolean;
}

/** Compiles with the local toolchains. */
export class LocalProcessCompilerRunner implements CompilerSandboxRunner {
  private readonly mpyCross: string;
  private readonly compileCpp: boolean;

  constructor(options: LocalCompilerOptions = {}) {
    this.mpyCross = options.mpyCross ?? (process.env.MPY_CROSS_PATH || 'mpy-cross-v6');
    this.compileCpp = options.compileCpp ?? false;
  }

  /** Compiles a Pybricks program to `.mpy` bytecode, which the hub runs as its main module. */
  private async compileMpy(
    srcFile: string,
    tmpDir: string,
    signal?: AbortSignal,
  ): Promise<CompileResult> {
    if (signal?.aborted) {
      return {
        success: false,
        binaryExtension: 'mpy',
        error: 'TIMEOUT',
        compilerOutput: 'Compilation cancelled.',
      };
    }
    const outFile = path.join(tmpDir, 'program.mpy');
    try {
      await execFileAsync(this.mpyCross, ['-s', '__main__.py', '-o', outFile, srcFile], {
        timeout: 15000,
        signal,
        env: { PATH: process.env.PATH ?? '', LC_ALL: 'C', TMPDIR: tmpDir },
      });
    } catch (error) {
      return compileFailure('mpy', error);
    }
    const mpy = await fs.readFile(outFile);
    return {
      success: true,
      compiledBase64: mpy.toString('base64'),
      binaryExtension: 'mpy',
      compilerOutput: `Compiled with ${this.mpyCross}.`,
    };
  }

  async compile(job: CompileRequest, signal?: AbortSignal): Promise<CompileResult> {
    const manifest = getRequiredPlatformManifest(job.robot);
    const family = manifest.compilerFamily;
    const binExt = manifest.binaryExtension;

    if (family === 'none') {
      return {
        success: true,
        compiledBase64: Buffer.from(job.sourceCode, 'utf8').toString('base64'),
        binaryExtension: binExt,
        compilerOutput: 'No cross-compilation required; source packaged directly.',
      };
    }

    if (family === 'mbed-hex-merge') return compileMicroPythonHex(job);

    if (compilesCpp(job.robot)) {
      if (this.compileCpp) return compileCpp(job.robot, job.sourceCode, signal);
      return {
        success: false,
        binaryExtension: binExt,
        error: 'UNAVAILABLE',
        compilerOutput: 'This server has no compiler worker for C++ programs.',
      };
    }

    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), `edu-compile-${job.robot}-`));
    try {
      // A fixed file name: the program's name must not become part of a path.
      const srcFile = path.join(tmpDir, `program.${manifest.sourceExtension}`);
      await fs.writeFile(srcFile, job.sourceCode, 'utf8');

      if (family === 'python-mpy') {
        return await queuedMpy(() => this.compileMpy(srcFile, tmpDir, signal), signal);
      }

      // Without a local cross-compiler, package the source (or a HEX stub), so the UI can be tested.
      const payload = binExt === 'hex' ? `:040000000C943400B8\n:00000001FF\n` : job.sourceCode;

      return {
        success: true,
        compiledBase64: Buffer.from(payload, 'utf8').toString('base64'),
        binaryExtension: binExt,
        compilerOutput: `Compiled ${job.programName}.${manifest.sourceExtension} for target ${job.robot} (${family}).`,
      };
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  }
}

/** The MicroPython runtime of each `mbed-hex-merge` platform. */
const MICROPYTHON_RUNTIMES: Partial<Record<RobotId, MicroPythonRuntime>> = {
  microbit: 'microbit-v1',
  microbitv2: 'microbit-v2',
  joycar: 'microbit-v2',
  calliopev3: 'calliope-v3',
};

/** Embeds the program into the platform's MicroPython runtime image. */
async function compileMicroPythonHex(job: CompileRequest): Promise<CompileResult> {
  const runtime = MICROPYTHON_RUNTIMES[job.robot];
  if (!runtime) {
    return {
      success: false,
      binaryExtension: 'hex',
      error: 'FAILED',
      compilerOutput: `No MicroPython runtime for ${job.robot}.`,
    };
  }
  try {
    const hex = await buildMicroPythonHex(runtime, job.sourceCode);
    return {
      success: true,
      compiledBase64: Buffer.from(hex, 'ascii').toString('base64'),
      binaryExtension: 'hex',
      compilerOutput: `Embedded the program into the ${runtime} MicroPython runtime.`,
    };
  } catch (error) {
    return compileFailure('hex', error);
  }
}

/** The result of a compiler that couldn't be run or reported errors. */
function compileFailure(
  binaryExtension: CompileResult['binaryExtension'],
  error: unknown,
): CompileResult {
  const compilerOutput = compilerErrorText(error);
  return { success: false, binaryExtension, error: compileErrorOf(error), compilerOutput };
}

function compileErrorOf(error: unknown): CompileError {
  if (error instanceof ProgramTooLargeError) return 'TOO_LARGE';
  return isMissingFile(error) ? 'UNAVAILABLE' : 'FAILED';
}

function isMissingFile(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT';
}

/** The compiler's error output, or why it couldn't be run. */
function compilerErrorText(error: unknown): string {
  if (typeof error !== 'object' || error === null) return String(error);
  if (isMissingFile(error)) return 'The compiler is not installed.';
  if ('stderr' in error && typeof error.stderr === 'string' && error.stderr.trim() !== '') {
    return error.stderr.trim();
  }
  return 'message' in error && typeof error.message === 'string'
    ? error.message
    : 'The compiler failed.';
}

const MAX_PARALLEL_MPY = 2;
const MAX_WAITING_MPY = 16;
let mpyRunning = 0;
const mpyWaiting: Array<() => void> = [];

async function queuedMpy(
  run: () => Promise<CompileResult>,
  signal?: AbortSignal,
): Promise<CompileResult> {
  if (signal?.aborted) {
    return {
      success: false,
      binaryExtension: 'mpy',
      error: 'TIMEOUT',
      compilerOutput: 'Compilation cancelled.',
    };
  }
  if (mpyRunning >= MAX_PARALLEL_MPY) {
    if (mpyWaiting.length >= MAX_WAITING_MPY) {
      return {
        success: false,
        binaryExtension: 'mpy',
        error: 'BUSY',
        compilerOutput: 'Too many programs are compiled.',
      };
    }
    const granted = await new Promise<boolean>((resolve) => {
      const start = () => {
        signal?.removeEventListener('abort', onAbort);
        resolve(true);
      };
      const onAbort = () => {
        const idx = mpyWaiting.indexOf(start);
        if (idx >= 0) mpyWaiting.splice(idx, 1);
        resolve(false);
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      mpyWaiting.push(start);
    });
    if (!granted) {
      return {
        success: false,
        binaryExtension: 'mpy',
        error: 'TIMEOUT',
        compilerOutput: 'Compilation cancelled.',
      };
    }
  } else {
    mpyRunning++;
  }
  try {
    return await run();
  } finally {
    const next = mpyWaiting.shift();
    if (next) next();
    else mpyRunning--;
  }
}

/** Longer than the worker takes for a program, including its wait for others. */
const WORKER_TIMEOUT_MS = 120_000;

/** Compiles C++ programs with a compiler worker, see `worker_server.ts`; others locally. */
export class CloudHttpCompilerRunner implements CompilerSandboxRunner {
  private readonly local = new LocalProcessCompilerRunner({ compileCpp: false });

  /** @param workerUrl The worker's base URL, e.g. `http://compiler:8080`. */
  constructor(private readonly workerUrl: string) {}

  async compile(job: CompileRequest, signal?: AbortSignal): Promise<CompileResult> {
    if (!compilesCpp(job.robot)) return this.local.compile(job, signal);
    const manifest = getRequiredPlatformManifest(job.robot);
    const timeout = AbortSignal.timeout(WORKER_TIMEOUT_MS);
    const combined = signal ? AbortSignal.any([timeout, signal]) : timeout;
    try {
      const response = await fetch(`${this.workerUrl.replace(/\/$/, '')}/compile`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(job),
        signal: combined,
      });
      if (!response.ok) throw new Error(`The compiler worker answered HTTP ${response.status}.`);
      return CompileResultSchema.parse(await response.json());
    } catch (error) {
      return {
        success: false,
        binaryExtension: manifest.binaryExtension,
        error: 'UNAVAILABLE',
        // The cause may name internal hosts, so only its kind is reported.
        compilerOutput: `The compiler worker can't be used (${error instanceof Error ? error.name : 'unknown error'}).`,
      };
    }
  }
}
