/** The HTTP server of the compiler worker, which compiles C++ programs in its own container. */
import * as crypto from 'node:crypto';
import * as http from 'node:http';
import type { CompileResult, RobotId } from '@edulab/protocol';
import { CompileRequestSchema } from '@edulab/protocol';
import { compileCpp, compilesCpp } from './cpp_compilers.js';

/** Far above the size of any program. */
const MAX_BODY_BYTES = 1_000_000;
const HEADERS_TIMEOUT_MS = 10_000;
const REQUEST_TIMEOUT_MS = 45_000;
const MAX_CONNECTIONS = 64;
const MIN_WORKER_SECRET_LENGTH = 32;

export interface ValidatedWorkerConfig {
  host: string;
  port: number;
  secret?: string;
}

/**
 * Validates worker startup configuration, failing closed unless `--dev` is explicitly passed.
 */
export function validateWorkerStartupConfig(
  env: NodeJS.ProcessEnv = process.env,
  argv: readonly string[] = process.argv,
  workerUid: number | undefined = process.getuid?.(),
  creds?: { uid: number; gid: number },
): ValidatedWorkerConfig {
  const dev = argv.includes('--dev');
  const secret = env.COMPILER_WORKER_SECRET?.trim() || undefined;
  if (!dev) {
    if (!secret || secret.length < MIN_WORKER_SECRET_LENGTH) {
      throw new Error(
        `COMPILER_WORKER_SECRET must be set to at least ${MIN_WORKER_SECRET_LENGTH} characters unless --dev is passed.`,
      );
    }
    if (!creds) {
      throw new Error(
        'COMPILER_TOOL_UID and COMPILER_TOOL_GID must be set unless --dev is passed.',
      );
    }
  }
  if (creds && workerUid !== undefined && workerUid === creds.uid) {
    throw new Error('COMPILER_TOOL_UID must differ from the worker process UID.');
  }
  const host = env.HOST?.trim() || '127.0.0.1';
  const port = Number(env.PORT ?? 8080);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error('PORT must be a valid TCP port number.');
  }
  return { host, port, secret };
}

type Compile = (robot: RobotId, sourceCode: string, signal?: AbortSignal) => Promise<CompileResult>;

export interface WorkerServerOptions {
  compile?: Compile;
  /** Shared bearer secret required on `POST /compile` when set. */
  secret?: string;
}

/** The worker's server: `GET /health` and `POST /compile` (a `CompileRequest`). */
export function createWorkerServer(
  compileOrOptions: Compile | WorkerServerOptions = compileCpp,
): http.Server {
  const compile =
    typeof compileOrOptions === 'function'
      ? compileOrOptions
      : (compileOrOptions.compile ?? compileCpp);
  const secret =
    typeof compileOrOptions === 'function'
      ? process.env.COMPILER_WORKER_SECRET || undefined
      : (compileOrOptions.secret ?? (process.env.COMPILER_WORKER_SECRET || undefined));

  const server = http.createServer((request, response) => {
    const controller = new AbortController();
    const onClose = () => {
      if (!response.writableEnded) controller.abort();
    };
    response.on('close', onClose);
    if (response.destroyed) controller.abort();
    handle(request, compile, secret, controller.signal)
      .then(
        ({ status, body, destroySocket }) => {
          if (!response.writableEnded) {
            reply(response, status, body, destroySocket);
          }
          if (destroySocket) request.socket?.destroy();
        },
        (error: unknown) => {
          console.error(error);
          if (!response.writableEnded) reply(response, 500, { message: 'Internal error' });
        },
      )
      .finally(() => response.off('close', onClose));
  });
  server.headersTimeout = HEADERS_TIMEOUT_MS;
  server.requestTimeout = REQUEST_TIMEOUT_MS;
  server.maxConnections = MAX_CONNECTIONS;
  return server;
}

interface Answer {
  status: number;
  body: object;
  destroySocket?: boolean;
}

function sha256(value: string): Buffer {
  return crypto.createHash('sha256').update(value, 'utf8').digest();
}

function authorized(request: http.IncomingMessage, secret: string | undefined): boolean {
  if (!secret) return true;
  const header = request.headers.authorization;
  if (!header?.startsWith('Bearer ')) return false;
  // Compare fixed-width SHA-256 digests so timing cannot reveal `secret.length`.
  return crypto.timingSafeEqual(sha256(header.slice(7)), sha256(secret));
}

async function handle(
  request: http.IncomingMessage,
  compile: Compile,
  secret: string | undefined,
  signal: AbortSignal,
): Promise<Answer> {
  if (request.method === 'GET' && request.url === '/health') {
    return { status: 200, body: { status: 'ok' } };
  }
  if (request.method !== 'POST' || request.url !== '/compile') {
    return { status: 404, body: { message: 'Not found' } };
  }
  if (!authorized(request, secret)) {
    return { status: 401, body: { message: 'Unauthorized' } };
  }
  const text = await readBody(request);
  if (text === undefined) {
    return { status: 413, body: { message: 'Request too large' }, destroySocket: true };
  }
  const job = CompileRequestSchema.safeParse(parseJson(text));
  if (!job.success) return { status: 400, body: { message: 'Invalid request' } };
  if (!compilesCpp(job.data.robot)) {
    return { status: 400, body: { message: 'No C++ compiler for this robot' } };
  }
  return { status: 200, body: await compile(job.data.robot, job.data.sourceCode, signal) };
}

/** The request's body; stops reading immediately and returns undefined if too large. */
async function readBody(request: http.IncomingMessage): Promise<string | undefined> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const data = Buffer.from(chunk as Uint8Array);
    size += data.length;
    if (size > MAX_BODY_BYTES) return undefined;
    chunks.push(data);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function reply(
  response: http.ServerResponse,
  status: number,
  body: object,
  closeConnection = false,
): void {
  response.writeHead(status, {
    'Content-Type': 'application/json',
    ...(closeConnection ? { Connection: 'close' } : {}),
  });
  response.end(JSON.stringify(body));
}
