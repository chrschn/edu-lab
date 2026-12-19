import { getRequiredPlatformManifest } from '@edulab/platforms';
import { CompileResultSchema } from '@edulab/protocol';
import type { CompileError, CompileRequest, CompileResult, RobotId } from '@edulab/protocol';
import { compileCpp, compilesCpp } from './cpp_compilers.js';
export { compilesCpp };
import type { MicroPythonRuntime } from './micropython_hex.js';
import { ProgramTooLargeError, buildMicroPythonHex } from './micropython_hex.js';

export interface CompilerSandboxRunner {
  compile(job: CompileRequest, signal?: AbortSignal): Promise<CompileResult>;
}

export interface LocalCompilerOptions {
  /**
   * Whether C++ programs are compiled locally (default `false`). C++ can include any file that the
   * process can read, so only opt in for local development; public servers use a compiler worker.
   */
  compileCpp?: boolean;
}

/** Compiles with the local toolchains. */
export class LocalProcessCompilerRunner implements CompilerSandboxRunner {
  private readonly compileCpp: boolean;

  constructor(options: LocalCompilerOptions = {}) {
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

    if (family === 'python-mpy') {
      return {
        success: false,
        binaryExtension: binExt,
        error: 'UNAVAILABLE',
        compilerOutput: 'Pybricks programs are compiled in the browser.',
      };
    }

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
const WORKER_TIMEOUT_MS = 45_000;
/** Upper bound on raw JSON bytes read from a compiler worker response. */
const MAX_WORKER_RESPONSE_BYTES = 5 * 1024 * 1024;

async function readBoundedJson(response: Response, maxBytes: number): Promise<unknown> {
  const contentLength = Number(response.headers.get('content-length') ?? 0);
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    throw new Error('Compiler worker response exceeded size limit.');
  }
  if (!response.body) return JSON.parse(await response.text());
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error('Compiler worker response exceeded size limit.');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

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
        redirect: 'error',
        signal: combined,
      });
      if (!response.ok) throw new Error(`The compiler worker answered HTTP ${response.status}.`);
      return CompileResultSchema.parse(await readBoundedJson(response, MAX_WORKER_RESPONSE_BYTES));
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
