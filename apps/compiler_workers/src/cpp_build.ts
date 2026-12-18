/** What the C++ builds of all boards share: their queue, their folder and their tool runs. */
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import type { CompileError, CompileResult } from '@edulab/protocol';
import type { ToolResult } from './run_tool.js';
import { runTool } from './run_tool.js';

/** Wall-clock and CPU budget across the entire multi-step C++ build (~10x normal student builds). */
const BUILD_TIMEOUT_MS = 10_000;
const BUILD_CPU_SECONDS = 10;
// One build at a time per worker process so concurrent jobs cannot read each other's files.
const MAX_PARALLEL = 1;
const MAX_WAITING = 32;

export interface ToolCredentials {
  uid: number;
  gid: number;
}

/**
 * Parses `COMPILER_TOOL_UID` and `COMPILER_TOOL_GID` for dropping privileges on tool spawns.
 * Returns undefined when neither is set; throws if partially set, non-numeric, or root (0).
 */
export function resolveToolCredentials(
  env: NodeJS.ProcessEnv = process.env,
): ToolCredentials | undefined {
  const rawUid = env.COMPILER_TOOL_UID?.trim();
  const rawGid = env.COMPILER_TOOL_GID?.trim();
  if (!rawUid && !rawGid) return undefined;
  if (!rawUid || !rawGid) {
    throw new Error('COMPILER_TOOL_UID and COMPILER_TOOL_GID must both be set.');
  }
  const uid = parsePositiveInt(rawUid, 'COMPILER_TOOL_UID');
  const gid = parsePositiveInt(rawGid, 'COMPILER_TOOL_GID');
  return { uid, gid };
}

function parsePositiveInt(raw: string, name: string): number {
  if (!/^\d+$/.test(raw)) {
    throw new Error(`${name} must be a positive integer.`);
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`${name} must be greater than 0 (non-root).`);
  }
  return value;
}

/** Whether `prlimit` resource caps should wrap toolchain spawns (default on for Linux). */
export function shouldApplyToolLimits(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): boolean {
  if (env.COMPILER_TOOL_LIMITS === 'false') return false;
  return env.COMPILER_TOOL_LIMITS === 'true' || platform === 'linux';
}


let running = 0;
const waiting: Array<() => void> = [];

/** Runs the build once fewer than `MAX_PARALLEL` others run; fails if too many wait or aborted. */
export async function queuedBuild(
  build: () => Promise<CompileResult>,
  signal?: AbortSignal,
): Promise<CompileResult> {
  if (signal?.aborted) return failure('TIMEOUT', 'Compilation cancelled.');
  if (running >= MAX_PARALLEL) {
    if (waiting.length >= MAX_WAITING) return failure('BUSY', 'Too many programs are compiled.');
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
    return await build();
  } finally {
    // The next program takes over this one's place.
    const next = waiting.shift();
    if (next) next();
    else running--;
  }
}

/** A build's own folder, with the program in `program.cpp`. */
export interface BuildDir {
  dir: string;
  /** Runs a tool of the toolchain in the folder, with nothing of the server's environment. */
  tool(name: string, args: string[]): Promise<ToolResult>;
  /** The output without the paths of the folder, the libraries and the toolchain. */
  clean(output: string): string;
}

/**
 * Builds the program in a new folder, which is removed afterwards.
 * @param bin The toolchain's `bin` folder; undefined to look the tools up in the `PATH`.
 * @param sdk The folder of the libraries, whose path is removed from the output.
 */
export async function inBuildDir(
  name: string,
  bin: string | undefined,
  sdk: string,
  sourceCode: string,
  build: (dir: BuildDir) => Promise<CompileResult>,
  signal?: AbortSignal,
): Promise<CompileResult> {
  const buildTimeout = AbortSignal.timeout(BUILD_TIMEOUT_MS);
  const buildSignal = signal ? AbortSignal.any([buildTimeout, signal]) : buildTimeout;
  const startedAt = Date.now();
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), `edu-compile-${name}-`));
  try {
    // A fixed file name: the program's name must not become part of a path.
    const sourcePath = path.join(dir, 'program.cpp');
    await fs.writeFile(sourcePath, sourceCode, { encoding: 'utf8', mode: 0o600 });
    const creds = resolveToolCredentials();
    if (creds) {
      await fs.chmod(dir, 0o700);
      await fs.chown(sourcePath, creds.uid, creds.gid);
      await fs.chown(dir, creds.uid, creds.gid);
    }
    return await build({
      dir,
      tool: (tool, args) =>
        runTool(bin ? path.join(bin, tool) : tool, args, {
          cwd: dir,
          env: {
            PATH: [bin, process.env.PATH].filter(Boolean).join(path.delimiter),
            LC_ALL: 'C',
            TMPDIR: dir,
          },
          timeoutMs: Math.max(250, BUILD_TIMEOUT_MS - (Date.now() - startedAt)),
          signal: buildSignal,
          uid: creds?.uid,
          gid: creds?.gid,
          limits: shouldApplyToolLimits()
            ? {
                asBytes: 512 * 1024 * 1024,
                fsizeBytes: 32 * 1024 * 1024,
                cpuSeconds: BUILD_CPU_SECONDS,
              }
            : undefined,
        }),
      clean: (output) => {
        // The toolchain's own files, such as its linker, by their names only.
        const toolchain = bin ? new RegExp(`${escapeRegExp(bin)}/(?:\\S*/)?`, 'g') : undefined;
        const cleaned = output.replaceAll(`${dir}/`, '').replaceAll(`${sdk}/`, '');
        return (toolchain ? cleaned.replace(toolchain, '') : cleaned).trim();
      },
    });
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

/** The text as a pattern that matches it literally. */
function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Runs the tools one after another; the failure of the first that fails, or undefined.
 * @param tooLarge The linker's messages about programs that don't fit into the flash or the RAM.
 */
export async function runSteps(
  build: BuildDir,
  steps: ReadonlyArray<readonly [string, string[]]>,
  tooLarge: RegExp,
): Promise<CompileResult | undefined> {
  for (const [name, args] of steps) {
    const { outcome, output } = await build.tool(name, args);
    if (outcome === 'ok') continue;
    if (outcome === 'not-installed') return failure('UNAVAILABLE', `${name} is not installed.`);
    if (outcome === 'timeout') return failure('TIMEOUT', build.clean(output));
    return failure(tooLarge.test(output) ? 'TOO_LARGE' : 'FAILED', build.clean(output));
  }
  return undefined;
}

export function failure(error: CompileError, compilerOutput: string): CompileResult {
  return { success: false, binaryExtension: 'hex', error, compilerOutput };
}
