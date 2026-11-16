import { PushCmdRequestSchema } from '@edulab/protocol';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { RouteContext } from './route_context.js';

/** The polling protocol of robot daemons (`/rest/pushcmd`, `/rest/download`). */
export function registerDaemonRoutes(app: FastifyInstance, ctx: RouteContext): void {
  app.post('/rest/pushcmd', async (request) => {
    const req = PushCmdRequestSchema.parse(request.body);
    return ctx.communicator.handlePushCmd(req);
  });

  app.post('/rest/download', async (request, reply) => {
    const schema = z.object({ token: z.string().min(1) });
    const { token } = schema.parse(request.body);
    const artifact = ctx.communicator.consumeQueuedArtifact(token);
    if (!artifact) {
      return reply.status(404).send({ rc: 'error', message: 'No artifact queued for token' });
    }
    reply.header('pragma', 'public');
    reply.header('Filename', `${artifact.programName}.${artifact.binaryExtension}`);
    reply.header('Content-Type', 'application/octet-stream');
    return reply.send(artifact.binaryBuffer);
  });
}
