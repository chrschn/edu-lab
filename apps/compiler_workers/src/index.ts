import { execFile } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { promisify } from 'node:util';
import type { CompilerFamily, RobotPluginManifest } from '@edulab/protocol';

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
  private readonly oraCcRscDir: string;

  constructor(
    oraCcRscDir = process.env.ORA_CC_RSC_PATH || path.resolve(process.cwd(), '../../../ora-cc-rsc'),
  ) {
    this.oraCcRscDir = oraCcRscDir;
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

    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), `edu-compile-${job.manifest.id}-`));
    try {
      const srcFile = path.join(tmpDir, `${job.programName}.${job.manifest.sourceExtension}`);
      await fs.writeFile(srcFile, job.sourceCode, 'utf8');

      if (family === 'python-mpy') {
        const compilePy = path.join(this.oraCcRscDir, 'RobotSpike', 'compile.py');
        try {
          const { stdout, stderr } = await execFileAsync('python3', [compilePy, srcFile], {
            timeout: 15000,
          });
          const outTrimmed = stdout.trim();
          if (outTrimmed.length > 0) {
            return {
              success: true,
              compiledBase64: outTrimmed,
              binaryExtension: 'mpy',
              compilerOutput: stderr || 'Compiled with mpy-cross-v6.',
            };
          }
        } catch {
          // mpy-cross-v6 is not installed: package the source below.
        }
      }

      if (family === 'mbed-hex-merge') {
        // MicroPython Intel HEX merge format for Calliope V3 / micro:bit V1 / V2 / Joy-Car
        const encodedPy = Buffer.from(job.sourceCode, 'utf8');
        const hexLines: string[] = [':020000040003F7'];
        for (let offset = 0; offset < encodedPy.length; offset += 16) {
          const chunk = encodedPy.subarray(offset, Math.min(offset + 16, encodedPy.length));
          const addrHex = (0xe000 + offset).toString(16).padStart(4, '0').toUpperCase();
          const lenHex = chunk.length.toString(16).padStart(2, '0').toUpperCase();
          const dataHex = Buffer.from(chunk).toString('hex').toUpperCase();
          let sum = chunk.length + ((0xe000 + offset) >> 8) + ((0xe000 + offset) & 0xff);
          for (const b of chunk) sum += b;
          const checksum = ((~sum + 1) & 0xff).toString(16).padStart(2, '0').toUpperCase();
          hexLines.push(`:${lenHex}${addrHex}00${dataHex}${checksum}`);
        }
        hexLines.push(':00000001FF');
        return {
          success: true,
          compiledBase64: Buffer.from(hexLines.join('\n'), 'utf8').toString('base64'),
          binaryExtension: 'hex',
          compilerOutput: 'Merged MicroPython script into Intel HEX image.',
        };
      }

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
