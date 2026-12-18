import { spawn } from 'node:child_process';

export interface ToolOptions {
  cwd: string;
  /** The complete environment; nothing of the server's own is passed on. */
  env: Record<string, string>;
  timeoutMs: number;
  signal?: AbortSignal;
  uid?: number;
  gid?: number;
}

export interface ToolResult {
  outcome: 'ok' | 'failed' | 'not-installed' | 'timeout';
  /** What the tool wrote to stdout and stderr, up to `MAX_OUTPUT` characters. */
  output: string;
}

const MAX_OUTPUT = 20_000;

/** Runs a tool without a shell. */
export function runTool(file: string, args: string[], options: ToolOptions): Promise<ToolResult> {
  if (options.signal?.aborted) {
    return Promise.resolve({ outcome: 'timeout', output: 'Compilation cancelled.' });
  }
  return new Promise((resolve) => {
    // Its own process group, so that the compiler's child processes end with it.
    const child = spawn(file, args, {
      cwd: options.cwd,
      env: options.env,
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      ...(options.uid !== undefined ? { uid: options.uid } : {}),
      ...(options.gid !== undefined ? { gid: options.gid } : {}),
    });
    let output = '';
    let timedOut = false;
    const collect = (data: Buffer): void => {
      if (output.length < MAX_OUTPUT) output = (output + data.toString()).slice(0, MAX_OUTPUT);
    };
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);

    const killGroup = () => {
      if (child.pid === undefined) return;
      try {
        process.kill(-child.pid, 'SIGKILL');
      } catch {
        // The processes have just ended.
      }
    };

    const onAbort = () => {
      timedOut = true;
      killGroup();
    };
    options.signal?.addEventListener('abort', onAbort, { once: true });

    const timer = setTimeout(() => {
      timedOut = true;
      killGroup();
    }, options.timeoutMs);

    const cleanup = () => {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', onAbort);
    };

    child.on('error', (error) => {
      cleanup();
      const missing = 'code' in error && error.code === 'ENOENT';
      resolve({ outcome: missing ? 'not-installed' : 'failed', output: error.message });
    });
    child.on('close', (code) => {
      cleanup();
      killGroup();
      if (timedOut) resolve({ outcome: 'timeout', output });
      else resolve({ outcome: code === 0 ? 'ok' : 'failed', output });
    });
  });
}
