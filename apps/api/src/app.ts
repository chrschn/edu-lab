import * as crypto from 'node:crypto';
import cors from '@fastify/cors';
import type { CompilerSandboxRunner } from '@edulab/compiler-workers';
import { LocalProcessCompilerRunner } from '@edulab/compiler-workers';
import type { BlocklyWorkspaceState } from '@edulab/core-ast';
import {
  generateStackMachineBytecode,
  generateTargetSourceCode,
  migrateLegacyXml,
  parseBlocklyWorkspaceToAst,
  validateProgramAgainstConfiguration,
} from '@edulab/core-ast';
import {
  getDefaultPlatformId,
  getPlatformManifest,
  getVisiblePlatforms,
  setPlatformAvailability,
} from '@edulab/platforms';
import {
  ConfigurationModelSchema,
  ProjectWorkflowRequestSchema,
  PushCmdRequestSchema,
} from '@edulab/protocol';
import type { PlatformAvailabilityConfig } from '@edulab/protocol';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import Fastify from 'fastify';
import { z } from 'zod';
import { hashPassword, verifyPassword } from './auth/password.js';
import type { AppDatabase } from './db/client.js';
import { configurations, programs, users } from './db/schema.js';
import { RobotCommunicator } from './services/robot_communicator.js';

export interface BuildAppOptions {
  db: AppDatabase;
  compilerRunner?: CompilerSandboxRunner;
  robotCommunicator?: RobotCommunicator;
  platformAvailability?: PlatformAvailabilityConfig;
}

function unknownRobotReply(robot: string): { rc: 'error'; message: string; diagnostics: [] } {
  return { rc: 'error', message: `Unknown robot platform "${robot}".`, diagnostics: [] };
}

/** Whether a robot exists and is not disabled. */
function isLoadableRobot(robot: string): boolean {
  return getPlatformManifest(robot) !== undefined;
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

  const db = options.db;
  const compiler = options.compilerRunner ?? new LocalProcessCompilerRunner();
  const communicator = options.robotCommunicator ?? new RobotCommunicator();

  // 1. Handshake & Platform Discovery (`/api/init`)
  app.get('/api/init', async () => {
    return {
      version: '1.0.0-next',
      serverTime: new Date().toISOString(),
      defaultRobot: getDefaultPlatformId(),
      robots: getVisiblePlatforms(),
    };
  });

  // 2. Project Workflow Execution (`showsource`, `getsimulationcode`, `compile`, `compilenative`, `run`)
  app.post('/api/projectWorkflow', async (request, reply) => {
    const parsed = ProjectWorkflowRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        rc: 'error',
        message: parsed.error.message,
        diagnostics: [],
      });
    }

    const req = parsed.data;
    const manifest = getPlatformManifest(req.robot);
    if (!manifest) {
      return reply.status(404).send(unknownRobotReply(req.robot));
    }

    if (req.workflow === 'compilenative' || req.workflow === 'runnative') {
      const sourceCode = req.sourceCode ?? '';
      const compileRes = await compiler.compile({
        manifest,
        programName: req.programName,
        sourceCode,
        extensionFiles: req.extensionFiles,
      });

      if (req.token && compileRes.compiledBase64) {
        communicator.queueProgramForToken(req.token, {
          programName: req.programName,
          binaryExtension: compileRes.binaryExtension,
          binaryBuffer: Buffer.from(compileRes.compiledBase64, 'base64'),
          queuedAt: Date.now(),
        });
      }

      return {
        rc: compileRes.success ? 'ok' : 'error',
        sourceCode,
        compiledCodeBase64: compileRes.compiledBase64,
        binaryExtension: compileRes.binaryExtension,
        compilerOut: compileRes.compilerOutput,
        diagnostics: [],
      };
    }

    // The request schema only guarantees a JSON object; the AST parser tolerates incomplete
    // block states, so the Blockly workspace shape is not validated further here.
    const workspaceState = (req.programJson ?? {
      blocks: { languageVersion: 0, blocks: [] },
    }) as unknown as BlocklyWorkspaceState;
    const ast = parseBlocklyWorkspaceToAst(workspaceState, manifest.id);
    const validation = validateProgramAgainstConfiguration(ast, req.configuration, manifest);

    const sourceCode = generateTargetSourceCode(ast, req.configuration, manifest, req.programName);

    if (req.workflow === 'showsource') {
      return {
        rc: validation.valid ? 'ok' : 'error',
        sourceCode,
        diagnostics: validation.diagnostics,
      };
    }

    if (req.workflow === 'getsimulationcode') {
      const simProgram = generateStackMachineBytecode(ast, req.configuration);
      return {
        rc: validation.valid ? 'ok' : 'error',
        sourceCode,
        simProgram,
        diagnostics: validation.diagnostics,
      };
    }

    // `compile` or `run`: abort on validation errors
    if (!validation.valid) {
      return {
        rc: 'error',
        message: 'Program contains hardware configuration mismatches.',
        sourceCode,
        diagnostics: validation.diagnostics,
      };
    }

    const compileRes = await compiler.compile({
      manifest,
      programName: req.programName,
      sourceCode,
      extensionFiles: req.extensionFiles,
    });

    if (req.token && compileRes.compiledBase64) {
      communicator.queueProgramForToken(req.token, {
        programName: req.programName,
        binaryExtension: compileRes.binaryExtension,
        binaryBuffer: Buffer.from(compileRes.compiledBase64, 'base64'),
        queuedAt: Date.now(),
      });
    }

    return {
      rc: compileRes.success ? 'ok' : 'error',
      sourceCode,
      compiledCodeBase64: compileRes.compiledBase64,
      binaryExtension: compileRes.binaryExtension,
      compilerOut: compileRes.compilerOutput,
      diagnostics: validation.diagnostics,
    };
  });

  // 3. User Registration & Authentication
  app.post('/api/users/register', async (request, reply) => {
    const schema = z.object({
      account: z.string().min(1),
      password: z.string().min(4),
      email: z.string().email().optional(),
      userName: z.string().default(''),
    });
    const body = schema.parse(request.body);
    const existing = await db.select().from(users).where(eq(users.account, body.account));
    if (existing.length > 0) {
      return reply.status(409).send({ rc: 'error', message: 'Account already exists' });
    }
    const [created] = await db
      .insert(users)
      .values({
        account: body.account,
        passwordHash: hashPassword(body.password),
        hashAlgorithm: 'scrypt',
        email: body.email ?? null,
        userName: body.userName,
        // Clients can't choose their role; only students register themselves.
        role: 'STUDENT',
        isActivated: true,
      })
      .returning();

    return {
      rc: 'ok',
      user: {
        id: created.id,
        account: created.account,
        email: created.email,
        userName: created.userName,
        role: created.role,
      },
    };
  });

  app.post('/api/users/login', async (request, reply) => {
    const schema = z.object({
      account: z.string().min(1),
      password: z.string().min(1),
    });
    const body = schema.parse(request.body);
    const [user] = await db.select().from(users).where(eq(users.account, body.account));
    if (!user) {
      return reply.status(401).send({ rc: 'error', message: 'Invalid credentials' });
    }

    const verification = verifyPassword(body.password, user.passwordHash, user.legacySaltHex);
    if (!verification.valid) {
      return reply.status(401).send({ rc: 'error', message: 'Invalid credentials' });
    }

    // Transparently upgrade migrated `scrypt-over-sha1` accounts to direct `scrypt`
    const rehash = verification.needsRehashUpgrade
      ? { passwordHash: hashPassword(body.password), legacySaltHex: null, hashAlgorithm: 'scrypt' }
      : {};
    await db
      .update(users)
      .set({ ...rehash, lastLoginAt: new Date() })
      .where(eq(users.id, user.id));

    return {
      rc: 'ok',
      user: {
        id: user.id,
        account: user.account,
        email: user.email,
        userName: user.userName,
        role: user.role,
      },
    };
  });

  // 4. User-Saved Configurations in the Cloud (`/api/configurations`)
  app.get('/api/configurations', async (request) => {
    const query = request.query as { ownerId?: string; robot?: string };
    const rows = await db.select().from(configurations);
    const filtered = rows.filter(
      (r) =>
        isLoadableRobot(r.robot) &&
        (!query.ownerId || r.ownerId === query.ownerId) &&
        (!query.robot || r.robot === query.robot),
    );
    return { rc: 'ok', configurations: filtered };
  });

  app.post('/api/configurations', async (request, reply) => {
    const schema = z.object({
      ownerId: z.string().uuid(),
      name: z.string().min(1),
      robot: z.string().min(1),
      configuration: ConfigurationModelSchema,
    });
    const body = schema.parse(request.body);
    if (!isLoadableRobot(body.robot)) {
      return reply.status(404).send(unknownRobotReply(body.robot));
    }
    const configHash = crypto
      .createHash('sha256')
      .update(JSON.stringify(body.configuration))
      .digest('hex');

    const [saved] = await db
      .insert(configurations)
      .values({
        ownerId: body.ownerId,
        name: body.name,
        robot: body.robot,
        configHash,
        configurationJson: body.configuration,
      })
      .returning();

    return { rc: 'ok', configuration: saved };
  });

  // 5. User Programs in the Cloud (`/api/programs`)
  app.get('/api/programs', async (request) => {
    const query = request.query as { ownerId?: string; robot?: string };
    const rows = await db.select().from(programs);
    const filtered = rows.filter(
      (r) =>
        isLoadableRobot(r.robot) &&
        (!query.ownerId || r.ownerId === query.ownerId) &&
        (!query.robot || r.robot === query.robot),
    );
    return { rc: 'ok', programs: filtered };
  });

  app.post('/api/programs', async (request, reply) => {
    const schema = z.object({
      ownerId: z.string().uuid(),
      name: z.string().min(1),
      robot: z.string().min(1),
      programJson: z.record(z.string(), z.unknown()),
      configuration: ConfigurationModelSchema,
      configName: z.string().nullable().default(null),
      tags: z.string().default(''),
    });
    const body = schema.parse(request.body);
    if (!isLoadableRobot(body.robot)) {
      return reply.status(404).send(unknownRobotReply(body.robot));
    }
    const configHash = crypto
      .createHash('sha256')
      .update(JSON.stringify(body.configuration))
      .digest('hex');

    const [saved] = await db
      .insert(programs)
      .values({
        ownerId: body.ownerId,
        authorId: body.ownerId,
        name: body.name,
        robot: body.robot,
        programJson: body.programJson,
        configName: body.configName,
        configHash,
        configurationJson: body.configuration,
        tags: body.tags,
      })
      .returning();

    return { rc: 'ok', program: saved };
  });

  // 6. On-the-Fly Legacy XML Import (`/api/legacy/migrate-xml`)
  app.post('/api/legacy/migrate-xml', async (request) => {
    const schema = z.object({
      xml: z.string().min(1),
      robot: z.string().optional(),
    });
    const body = schema.parse(request.body);
    const robot = getPlatformManifest(body.robot ?? '')?.id ?? getDefaultPlatformId();
    const migrated = migrateLegacyXml(body.xml, robot);
    return {
      rc: 'ok',
      ...migrated,
    };
  });

  // 7. Robot Daemon Endpoints (`/rest/pushcmd` & `/rest/download`)
  app.post('/rest/pushcmd', async (request) => {
    const req = PushCmdRequestSchema.parse(request.body);
    return communicator.handlePushCmd(req);
  });

  app.post('/rest/download', async (request, reply) => {
    const schema = z.object({ token: z.string().min(1) });
    const { token } = schema.parse(request.body);
    const artifact = communicator.consumeQueuedArtifact(token);
    if (!artifact) {
      return reply.status(404).send({ rc: 'error', message: 'No artifact queued for token' });
    }
    reply.header('pragma', 'public');
    reply.header('Filename', `${artifact.programName}.${artifact.binaryExtension}`);
    reply.header('Content-Type', 'application/octet-stream');
    return reply.send(artifact.binaryBuffer);
  });

  return app;
}
