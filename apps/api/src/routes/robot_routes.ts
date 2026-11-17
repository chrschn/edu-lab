import { RobotApproveRequestSchema, RobotTokenRequestSchema } from '@edulab/protocol';
import type { RobotApproveErrorResponse } from '@edulab/protocol';
import type { FastifyInstance } from 'fastify';
import type { RouteContext } from './route_context.js';
import { isLoadableRobot, unknownRobotReply } from './route_context.js';

/** The web app's link to token-daemon robots: token approval, status, and disconnect. */
export function registerRobotRoutes(app: FastifyInstance, ctx: RouteContext): void {
  app.post('/api/robot/token', async (request, reply) => {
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

  app.get('/api/robot/status', async (request) => {
    const { token } = RobotTokenRequestSchema.parse(request.query);
    return ctx.communicator.getStatus(token);
  });

  app.post('/api/robot/disconnect', async (request, reply) => {
    const { token } = RobotTokenRequestSchema.parse(request.body);
    ctx.communicator.disconnect(token);
    return reply.status(204).send();
  });
}
