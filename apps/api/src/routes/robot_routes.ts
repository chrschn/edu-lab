import { RobotApproveRequestSchema, RobotTokenRequestSchema } from '@edulab/protocol';
import type { RobotApproveErrorResponse } from '@edulab/protocol';
import type { FastifyInstance } from 'fastify';
import { sendError } from '../auth/session.js';
import type { WindowLimit } from '../auth/throttle.js';
import type { RouteContext } from './route_context.js';
import { isLoadableRobot, unknownRobotReply } from './route_context.js';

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
    if (!isLoadableRobot(robot)) {
      return reply.status(404).send(unknownRobotReply(robot));
    }
    const result = ctx.communicator.approveToken(token, robot);
    if (result.ok) return result.status;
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
    const { token } = RobotTokenRequestSchema.parse(request.query);
    return ctx.communicator.getStatus(token);
  });

  app.post('/api/robot/disconnect', async (request, reply) => {
    const wait = ctx.throttle.check([
      [`robot_disc:${ctx.throttle.ipKey(request.ip)}`, ROBOT_TOKEN_LIMIT],
    ]);
    if (wait > 0) return sendError(reply, 429, 'too_many_requests', wait);
    const { token } = RobotTokenRequestSchema.parse(request.body);
    ctx.communicator.disconnect(token);
    return reply.status(204).send();
  });
}
