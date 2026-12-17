/** The HTTP server of the compiler worker, which compiles C++ programs in its own container. */
import * as http from 'node:http';
import type { CompileResult, RobotId } from '@edulab/protocol';
import { CompileRequestSchema } from '@edulab/protocol';
import { compileCpp, compilesCpp } from './cpp_compilers.js';

/** Far above the size of any program. */
const MAX_BODY_BYTES = 1_000_000;

type Compile = (robot: RobotId, sourceCode: string, signal?: AbortSignal) => Promise<CompileResult>;

/** The worker's server: `GET /health` and `POST /compile` (a `CompileRequest`). */
export function createWorkerServer(compile: Compile = compileCpp): http.Server {
  return http.createServer((request, response) => {
    const controller = new AbortController();
    const onClose = () => {
      if (!response.writableEnded) controller.abort();
    };
    request.on('close', onClose);
    handle(request, compile, controller.signal)
      .then(
        ({ status, body }) => {
          if (!response.writableEnded) reply(response, status, body);
        },
        (error: unknown) => {
          console.error(error);
          if (!response.writableEnded) reply(response, 500, { message: 'Internal error' });
        },
      )
      .finally(() => request.off('close', onClose));
  });
}

interface Answer {
  status: number;
  body: object;
}

async function handle(
  request: http.IncomingMessage,
  compile: Compile,
  signal: AbortSignal,
): Promise<Answer> {
  if (request.method === 'GET' && request.url === '/health') {
    return { status: 200, body: { status: 'ok' } };
  }
  if (request.method !== 'POST' || request.url !== '/compile') {
    return { status: 404, body: { message: 'Not found' } };
  }
  const text = await readBody(request);
  if (text === undefined) return { status: 413, body: { message: 'Request too large' } };
  const job = CompileRequestSchema.safeParse(parseJson(text));
  if (!job.success) return { status: 400, body: { message: 'Invalid request' } };
  if (!compilesCpp(job.data.robot)) {
    return { status: 400, body: { message: 'No C++ compiler for this robot' } };
  }
  return { status: 200, body: await compile(job.data.robot, job.data.sourceCode, signal) };
}

/** The request's body; undefined if it is too large. */
async function readBody(request: http.IncomingMessage): Promise<string | undefined> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const data = Buffer.from(chunk as Uint8Array);
    size += data.length;
    // The rest is read but dropped, so that the client gets the answer.
    if (size <= MAX_BODY_BYTES) chunks.push(data);
  }
  return size <= MAX_BODY_BYTES ? Buffer.concat(chunks).toString('utf8') : undefined;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function reply(response: http.ServerResponse, status: number, body: object): void {
  response.writeHead(status, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify(body));
}
