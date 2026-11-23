import { spawn } from 'node:child_process';

export interface ToolOptions {
  cwd: string;
  /** The complete environment; nothing of the server's own is passed on. */
  env: Record<string, string>;
  timeoutMs: number;
}

export interface ToolResult {
  outcome: 'ok' | 'failed' | 'not-installed' | 'timeout';
  /** What the tool wrote to stdout and stderr, up to `MAX_OUTPUT` characters. */
  output: string;
}

const MAX_OUTPUT = 20_000;

/** Runs a tool without a shell. */
export function runTool(file: string, args: string[], options: ToolOptions): Promise<ToolResult> {
  return new Promise((resolve) => {
    // Its own process group, so that the compiler's child processes end with it.
    const child = spawn(file, args, {
      cwd: options.cwd,
      env: options.env,
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    let timedOut = false;
    const collect = (data: Buffer): void => {
      if (output.length < MAX_OUTPUT) output = (output + data.toString()).slice(0, MAX_OUTPUT);
    };
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);

    const timer = setTimeout(() => {
      timedOut = true;
      if (child.pid === undefined) return;
      try {
        process.kill(-child.pid, 'SIGKILL');
      } catch {
        // The processes have just ended.
      }
    }, options.timeoutMs);

    child.on('error', (error) => {
      clearTimeout(timer);
      const missing = 'code' in error && error.code === 'ENOENT';
      resolve({ outcome: missing ? 'not-installed' : 'failed', output: error.message });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (timedOut) resolve({ outcome: 'timeout', output });
      else resolve({ outcome: code === 0 ? 'ok' : 'failed', output });
    });
  });
}
