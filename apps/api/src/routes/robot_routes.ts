import { getPlatformManifest } from '@edulab/platforms';
import { RobotApproveRequestSchema, RobotTokenRequestSchema } from '@edulab/protocol';
import type { RobotApproveErrorResponse } from '@edulab/protocol';
import type { FastifyInstance } from 'fastify';
import { sendError } from '../auth/session.js';
import type { WindowLimit } from '../auth/throttle.js';
import type { RouteContext } from './route_context.js';
import { unknownRobotReply } from './route_context.js';

export const ROBOT_LINK_COOKIE = 'edu_robot_link';

const ROBOT_TOKEN_LIMIT: WindowLimit = { perMinute: 30, perHour: 300 };
const ROBOT_STATUS_LIMIT: WindowLimit = { perMinute: 180, perHour: 5400 };

/** The web app's link to token-daemon robots: token approval, status, and disconnect. */
export function registerRobotRoutes(app: FastifyInstance, ctx: RouteContext): void {
  app.post('/api/robot/token', async (request, reply) => {
    const wait = ctx.throttle.check([
      [`robot_token:${ctx.throttle.ipKey(request.ip)}`, ROBOT_TOKEN_LIMIT],
    ]);
    if (wait > 0) return sendError(reply, 429, 'too_many_requests', wait);
    const { token, robot } = RobotApproveRequestSchema.parse(request.body);
    const manifest = getPlatformManifest(robot);
    if (!manifest) {
      return reply.status(404).send(unknownRobotReply(robot));
    }
    const result = ctx.communicator.approveToken(token, robot, request.cookies[ROBOT_LINK_COOKIE]);
    if (result.ok) {
      await ctx.telemetry.recordRobotLink(manifest.id, 'token_approved');
      reply.setCookie(ROBOT_LINK_COOKIE, result.linkSecret, {
        httpOnly: true,
        secure: ctx.secureCookies,
        sameSite: 'lax',
        path: '/api',
      });
      return result.status;
    }
    await ctx.telemetry.recordRobotLink(
      manifest.id,
      result.code === 'NO_ROBOT_WAITING' ? 'token_no_robot' : 'token_wrong_robot',
    );
    const body: RobotApproveErrorResponse = {
      rc: 'error',
      code: result.code,
      firmwareName: result.firmwareName,
    };
    return reply.status(result.code === 'NO_ROBOT_WAITING' ? 404 : 409).send(body);
  });

  app.get('/api/robot/status', async (request, reply) => {
    const wait = ctx.throttle.check([
      [`robot_status:${ctx.throttle.ipKey(request.ip)}`, ROBOT_STATUS_LIMIT],
    ]);
    if (wait > 0) return sendError(reply, 429, 'too_many_requests', wait);
    const headerToken = request.headers['x-robot-token'];
    const rawToken = typeof headerToken === 'string' ? { token: headerToken } : request.query;
    const { token } = RobotTokenRequestSchema.parse(rawToken);
    if (!ctx.communicator.verifyLinkSecret(token, request.cookies[ROBOT_LINK_COOKIE])) {
      return reply.status(403).send({ state: 'disconnected' as const });
    }
    return ctx.communicator.getStatus(token);
  });

  app.post('/api/robot/disconnect', async (request, reply) => {
    const wait = ctx.throttle.check([
      [`robot_disc:${ctx.throttle.ipKey(request.ip)}`, ROBOT_TOKEN_LIMIT],
    ]);
    if (wait > 0) return sendError(reply, 429, 'too_many_requests', wait);
    const { token } = RobotTokenRequestSchema.parse(request.body);
    if (!ctx.communicator.verifyLinkSecret(token, request.cookies[ROBOT_LINK_COOKIE])) {
      return sendError(reply, 403, 'forbidden');
    }
    ctx.communicator.disconnect(token);
    reply.clearCookie(ROBOT_LINK_COOKIE, { path: '/api' });
    return reply.status(204).send();
  });
}
