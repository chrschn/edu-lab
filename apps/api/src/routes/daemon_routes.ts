import {
  DownloadRequestSchema,
  isValidProgramName,
  PushCmdRequestSchema,
  UNTITLED_PROGRAM_NAME,
} from '@edulab/protocol';
import type { FastifyInstance } from 'fastify';
import type { RouteContext } from './route_context.js';

/** Keeps only safe single-segment ASCII header characters for the daemon's `Filename` header. */
function safeDownloadBaseName(name: string): string {
  if (!isValidProgramName(name)) return UNTITLED_PROGRAM_NAME;
  const ascii = name.replace(/[^\x20-\x7e]/g, '_').trim();
  return ascii || UNTITLED_PROGRAM_NAME;
}

/** The polling protocol of robot daemons (`/rest/pushcmd`, `/rest/download`). */
export function registerDaemonRoutes(app: FastifyInstance, ctx: RouteContext): void {
  app.post('/rest/pushcmd', async (request) => {
    const req = PushCmdRequestSchema.parse(request.body);
    return ctx.communicator.handlePushCmd(req);
  });

  app.post('/rest/download', async (request, reply) => {
    const { token } = DownloadRequestSchema.parse(request.body);
    const artifact = ctx.communicator.consumeQueuedArtifact(token);
    if (!artifact) {
      return reply.status(404).send({ rc: 'error', message: 'No artifact queued for token' });
    }
    const fileName = `${safeDownloadBaseName(artifact.programName)}.${artifact.binaryExtension}`;
    reply.header('pragma', 'public');
    reply.header('Filename', fileName);
    // Unquoted: the ev3dev connector takes everything after the `=` as the file name.
    reply.header('Content-Disposition', `attachment; filename=${fileName}`);
    reply.header('Content-Type', 'application/octet-stream');
    return reply.send(artifact.binaryBuffer);
  });
}
