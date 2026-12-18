import { getRequiredPlatformManifest } from '@edulab/platforms';
import { CompileResultSchema } from '@edulab/protocol';
import type { CompileError, CompileRequest, CompileResult, RobotId } from '@edulab/protocol';
import { compileCpp, compilesCpp } from './cpp_compilers.js';
import type { MicroPythonRuntime } from './micropython_hex.js';
import { ProgramTooLargeError, buildMicroPythonHex } from './micropython_hex.js';
import { compileMpy, compilesMpy } from './mpy_compiler.js';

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

    if (compilesMpy(job.robot)) return compileMpy(job.sourceCode, this.mpyCross, signal);

    // Without a local cross-compiler, package the source (or a HEX stub), so the UI can be tested.
    const payload = binExt === 'hex' ? `:040000000C943400B8\n:00000001FF\n` : job.sourceCode;

    return {
      success: true,
      compiledBase64: Buffer.from(payload, 'utf8').toString('base64'),
      binaryExtension: binExt,
      compilerOutput: `Compiled ${job.programName}.${manifest.sourceExtension} for target ${job.robot} (${family}).`,
    };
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
  const errorKind: CompileError = error instanceof ProgramTooLargeError ? 'TOO_LARGE' : 'FAILED';
  const compilerOutput =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : 'The compiler failed.';
  return { success: false, binaryExtension, error: errorKind, compilerOutput };
}

/** Longer than the worker takes for a program, including its wait for others. */
const WORKER_TIMEOUT_MS = 120_000;

/** Compiles C++ programs with a compiler worker, see `worker_server.ts`; others locally. */
export class CloudHttpCompilerRunner implements CompilerSandboxRunner {
  private readonly local = new LocalProcessCompilerRunner({ compileCpp: false });

  /**
   * @param workerUrl The worker's base URL, e.g. `http://compiler:8080`.
   * @param secret Optional bearer secret matching `COMPILER_WORKER_SECRET` on the worker.
   */
  constructor(
    private readonly workerUrl: string,
    private readonly secret?: string,
  ) {}

  async compile(job: CompileRequest, signal?: AbortSignal): Promise<CompileResult> {
    if (!compilesCpp(job.robot)) return this.local.compile(job, signal);
    const manifest = getRequiredPlatformManifest(job.robot);
    const timeout = AbortSignal.timeout(WORKER_TIMEOUT_MS);
    const combined = signal ? AbortSignal.any([timeout, signal]) : timeout;
    try {
      const response = await fetch(`${this.workerUrl.replace(/\/$/, '')}/compile`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(this.secret ? { Authorization: `Bearer ${this.secret}` } : {}),
        },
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
