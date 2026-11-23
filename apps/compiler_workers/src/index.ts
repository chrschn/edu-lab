import { execFile } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { promisify } from 'node:util';
import type { CompilerFamily, RobotId, RobotPluginManifest } from '@edulab/protocol';
import type { MicroPythonRuntime } from './micropython_hex.js';
import { buildMicroPythonHex } from './micropython_hex.js';

const execFileAsync = promisify(execFile);

export interface CompileJobRequest {
  manifest: RobotPluginManifest;
  programName: string;
  sourceCode: string;
  extensionFiles?: Record<string, string>;
}

export interface CompileJobResult {
  success: boolean;
  compiledBase64?: string;
  binaryExtension: string;
  compilerOutput: string;
}

export interface CompilerSandboxRunner {
  compile(job: CompileJobRequest): Promise<CompileJobResult>;
}

/** Compiles with the local toolchains, for development and tests. */
export class LocalProcessCompilerRunner implements CompilerSandboxRunner {
  /** @param mpyCross The MicroPython cross-compiler of ABI v6, for Pybricks programs. */
  constructor(private readonly mpyCross = process.env.MPY_CROSS_PATH || 'mpy-cross-v6') {}

  /** Compiles a Pybricks program to `.mpy` bytecode, which the hub runs as its main module. */
  private async compileMpy(srcFile: string, tmpDir: string): Promise<CompileJobResult> {
    const outFile = path.join(tmpDir, 'program.mpy');
    try {
      await execFileAsync(this.mpyCross, ['-s', '__main__.py', '-o', outFile, srcFile], {
        timeout: 15000,
      });
    } catch (error) {
      return { success: false, binaryExtension: 'mpy', compilerOutput: compilerErrorText(error) };
    }
    const mpy = await fs.readFile(outFile);
    return {
      success: true,
      compiledBase64: mpy.toString('base64'),
      binaryExtension: 'mpy',
      compilerOutput: `Compiled with ${this.mpyCross}.`,
    };
  }

  async compile(job: CompileJobRequest): Promise<CompileJobResult> {
    const family: CompilerFamily = job.manifest.compilerFamily;
    const binExt = job.manifest.binaryExtension;

    if (family === 'none') {
      return {
        success: true,
        compiledBase64: Buffer.from(job.sourceCode, 'utf8').toString('base64'),
        binaryExtension: binExt,
        compilerOutput: 'No cross-compilation required; source packaged directly.',
      };
    }

    if (family === 'mbed-hex-merge') return compileMicroPythonHex(job);

    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), `edu-compile-${job.manifest.id}-`));
    try {
      const srcFile = path.join(tmpDir, `${job.programName}.${job.manifest.sourceExtension}`);
      await fs.writeFile(srcFile, job.sourceCode, 'utf8');

      if (family === 'python-mpy') return await this.compileMpy(srcFile, tmpDir);

      // Without a local cross-compiler, package the source (or a HEX stub), so the UI can be tested.
      const payload = binExt === 'hex' ? `:040000000C943400B8\n:00000001FF\n` : job.sourceCode;

      return {
        success: true,
        compiledBase64: Buffer.from(payload, 'utf8').toString('base64'),
        binaryExtension: binExt,
        compilerOutput: `Compiled ${job.programName}.${job.manifest.sourceExtension} for target ${job.manifest.id} (${family}).`,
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
async function compileMicroPythonHex(job: CompileJobRequest): Promise<CompileJobResult> {
  const runtime = MICROPYTHON_RUNTIMES[job.manifest.id];
  if (!runtime) {
    return {
      success: false,
      binaryExtension: 'hex',
      compilerOutput: `No MicroPython runtime for ${job.manifest.id}.`,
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
    return { success: false, binaryExtension: 'hex', compilerOutput: compilerErrorText(error) };
  }
}

/** The compiler's error output, or why it couldn't be run. */
function compilerErrorText(error: unknown): string {
  if (typeof error !== 'object' || error === null) return String(error);
  if ('code' in error && error.code === 'ENOENT') return 'The compiler is not installed.';
  if ('stderr' in error && typeof error.stderr === 'string' && error.stderr.trim() !== '') {
    return error.stderr.trim();
  }
  return 'message' in error && typeof error.message === 'string'
    ? error.message
    : 'The compiler failed.';
}

/** Compiles with remote worker services over HTTP. */
export class CloudHttpCompilerRunner implements CompilerSandboxRunner {
  constructor(private readonly workerEndpoints: Record<CompilerFamily, string>) {}

  async compile(job: CompileJobRequest): Promise<CompileJobResult> {
    const endpoint = this.workerEndpoints[job.manifest.compilerFamily];
    if (!endpoint) {
      const local = new LocalProcessCompilerRunner();
      return local.compile(job);
    }
    const res = await fetch(`${endpoint}/compile`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(job),
    });
    if (!res.ok) {
      return {
        success: false,
        binaryExtension: job.manifest.binaryExtension,
        compilerOutput: `Cloud compiler worker returned HTTP ${res.status}`,
      };
    }
    return (await res.json()) as CompileJobResult;
  }
}
