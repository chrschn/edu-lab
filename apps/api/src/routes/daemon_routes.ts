import {
  DownloadRequestSchema,
  isValidProgramName,
  PushCmdRequestSchema,
  UNTITLED_PROGRAM_NAME,
} from '@edulab/protocol';
import type { FastifyInstance } from 'fastify';
import { sendError } from '../auth/session.js';
import type { WindowLimit } from '../auth/throttle.js';
import type { RouteContext } from './route_context.js';

const DAEMON_PUSH_LIMIT: WindowLimit = { perMinute: 120, perHour: 3600 };
const DAEMON_DOWNLOAD_LIMIT: WindowLimit = { perMinute: 60, perHour: 1200 };

/** Keeps only safe single-segment ASCII header characters for the daemon's `Filename` header. */
function safeDownloadBaseName(name: string): string {
  if (!isValidProgramName(name)) return UNTITLED_PROGRAM_NAME;
  const ascii = name.replace(/[^\x20-\x7e]/g, '_').trim();
  return ascii || UNTITLED_PROGRAM_NAME;
}

/** The polling protocol of robot daemons (`/rest/pushcmd`, `/rest/download`). */
export function registerDaemonRoutes(app: FastifyInstance, ctx: RouteContext): void {
  app.post('/rest/pushcmd', async (request, reply) => {
    const wait = ctx.throttle.check([
      [`daemon:${ctx.throttle.ipKey(request.ip)}`, DAEMON_PUSH_LIMIT],
    ]);
    if (wait > 0) return sendError(reply, 429, 'too_many_requests', wait);
    const req = PushCmdRequestSchema.parse(request.body);
    const controller = new AbortController();
    const onClose = () => {
      if (!reply.raw.writableEnded) controller.abort();
    };
    reply.raw.on('close', onClose);
    if (reply.raw.destroyed) controller.abort();
    try {
      const { response, event } = await ctx.communicator.handlePushCmdWithEvent(
        req,
        controller.signal,
      );
      if (event) await ctx.telemetry.recordRobotLink(event.robot, event.kind);
      return response;
    } finally {
      reply.raw.off('close', onClose);
    }
  });

  app.post('/rest/download', async (request, reply) => {
    const wait = ctx.throttle.check([
      [`daemon_dl:${ctx.throttle.ipKey(request.ip)}`, DAEMON_DOWNLOAD_LIMIT],
    ]);
    if (wait > 0) return sendError(reply, 429, 'too_many_requests', wait);
    const { token } = DownloadRequestSchema.parse(request.body);
    const artifact = ctx.communicator.consumeQueuedArtifact(token);
    if (!artifact) {
      return reply.status(404).send({ rc: 'error', message: 'No artifact queued for token' });
    }
    await ctx.telemetry.recordRobotLink(artifact.robot ?? 'unknown', 'artifact_downloaded');
    const fileName = `${safeDownloadBaseName(artifact.programName)}.${artifact.binaryExtension}`;
    reply.header('pragma', 'public');
    reply.header('Filename', fileName);
    // Unquoted: the ev3dev connector takes everything after the `=` as the file name.
    reply.header('Content-Disposition', `attachment; filename=${fileName}`);
    reply.header('Content-Type', 'application/octet-stream');
    return reply.send(artifact.binaryBuffer);
  });
}
