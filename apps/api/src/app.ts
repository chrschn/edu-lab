import cors from '@fastify/cors';
import type { CompilerSandboxRunner } from '@edulab/compiler-workers';
import { LocalProcessCompilerRunner } from '@edulab/compiler-workers';
import { setPlatformAvailability } from '@edulab/platforms';
import type { PlatformAvailabilityConfig } from '@edulab/protocol';
import type { FastifyInstance } from 'fastify';
import Fastify from 'fastify';
import { z } from 'zod';
import type { AppDatabase } from './db/client.js';
import type { ChatService } from './chat/chat_service.js';
import { registerChatRoutes } from './routes/chat_routes.js';
import { registerConfigurationRoutes } from './routes/configuration_routes.js';
import { registerDaemonRoutes } from './routes/daemon_routes.js';
import { registerLegacyRoutes } from './routes/legacy_routes.js';
import { registerProgramRoutes } from './routes/program_routes.js';
import type { RouteContext } from './routes/route_context.js';
import { registerRobotRoutes } from './routes/robot_routes.js';
import { registerUserRoutes } from './routes/user_routes.js';
import { registerWorkflowRoutes } from './routes/workflow_routes.js';
import { RobotCommunicator } from './services/robot_communicator.js';

export interface BuildAppOptions {
  db: AppDatabase;
  compilerRunner?: CompilerSandboxRunner;
  robotCommunicator?: RobotCommunicator;
  platformAvailability?: PlatformAvailabilityConfig;
  /** The chat buddy; disabled without it. */
  chat?: ChatService;
}

export async function buildFastifyApp(options: BuildAppOptions): Promise<FastifyInstance> {
  if (options.platformAvailability) {
    setPlatformAvailability(options.platformAvailability);
  }
  const app = Fastify({ logger: Boolean(process.env.DEBUG) });
  await app.register(cors, { origin: true });
  app.setErrorHandler((error, _request, reply) => {
    // Malformed request bodies and queries are the client's fault.
    if (error instanceof z.ZodError) {
      return reply
        .status(400)
        .send({ rc: 'error', message: 'Invalid request', issues: error.issues });
    }
    return reply.send(error);
  });

  const ctx: RouteContext = {
    db: options.db,
    chatAccess: options.chat?.access,
    compiler: options.compilerRunner ?? new LocalProcessCompilerRunner(),
    communicator: options.robotCommunicator ?? new RobotCommunicator(),
  };
  registerWorkflowRoutes(app, ctx);
  registerUserRoutes(app, ctx);
  registerConfigurationRoutes(app, ctx);
  registerProgramRoutes(app, ctx);
  registerLegacyRoutes(app, ctx);
  registerDaemonRoutes(app, ctx);
  registerRobotRoutes(app, ctx);
  registerChatRoutes(app, options.chat);
  return app;
}
