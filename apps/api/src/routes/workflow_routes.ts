import type { BlocklyWorkspaceState } from '@edulab/core-ast';
import {
  generateStackMachineBytecode,
  generateTargetSourceCode,
  parseBlocklyWorkspaceToAst,
  validateProgramAgainstConfiguration,
} from '@edulab/core-ast';
import { getDefaultPlatformId, getPlatformManifest, getVisiblePlatforms } from '@edulab/platforms';
import { ProjectWorkflowRequestSchema } from '@edulab/protocol';
import type { ProjectWorkflowRequest, RobotPluginManifest } from '@edulab/protocol';
import type { FastifyInstance } from 'fastify';
import type { RouteContext } from './route_context.js';
import { unknownRobotReply } from './route_context.js';

/** Compiles the source code and queues the binary for the robot with the request's token. */
async function compileAndQueue(
  ctx: RouteContext,
  manifest: RobotPluginManifest,
  req: ProjectWorkflowRequest,
  sourceCode: string,
) {
  const result = await ctx.compiler.compile({
    robot: manifest.id,
    programName: req.programName,
    sourceCode,
    extensionFiles: req.extensionFiles,
  });
  if (req.token && result.compiledBase64) {
    const queued = ctx.communicator.queueProgramForToken(req.token, {
      programName: req.programName,
      binaryExtension: result.binaryExtension,
      binaryBuffer: Buffer.from(result.compiledBase64, 'base64'),
      queuedAt: Date.now(),
    });
    if (!queued) {
      return {
        rc: 'error' as const,
        message: 'ROBOT_NOT_CONNECTED',
        sourceCode,
        compilerOut: result.compilerOutput,
      };
    }
  }
  return {
    rc: result.success ? ('ok' as const) : ('error' as const),
    sourceCode,
    compiledCodeBase64: result.compiledBase64,
    binaryExtension: result.binaryExtension,
    compilerOut: result.compilerOutput,
    compileError: result.error,
  };
}

/** The handshake (`/api/init`) and the project workflows (`/api/projectWorkflow`). */
export function registerWorkflowRoutes(app: FastifyInstance, ctx: RouteContext): void {
  app.get('/api/init', async () => {
    return {
      version: '1.0.0-edu',
      serverTime: new Date().toISOString(),
      defaultRobot: getDefaultPlatformId(),
      robots: getVisiblePlatforms(),
      chat: { enabled: ctx.chatAccess !== undefined, access: ctx.chatAccess ?? 'anonymous' },
    };
  });

  // `showsource`, `getsimulationcode`, `compile`, `compilenative`, `run`, `runnative`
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
      return {
        ...(await compileAndQueue(ctx, manifest, req, req.sourceCode ?? '')),
        diagnostics: [],
      };
    }

    // The request schema only guarantees a JSON object; the AST parser tolerates incomplete
    // block states, so the Blockly workspace shape is not validated further here.
    const workspaceState = (req.programJson ?? {
      blocks: { languageVersion: 0, blocks: [] },
    }) as unknown as BlocklyWorkspaceState;
    const ast = parseBlocklyWorkspaceToAst(workspaceState, manifest.id, req.neuralNetwork);
    const validation = validateProgramAgainstConfiguration(ast, req.configuration, manifest);

    const sourceCode = generateTargetSourceCode(ast, req.configuration, manifest, {
      programName: req.programName,
      locale: req.language,
    });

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
    return {
      ...(await compileAndQueue(ctx, manifest, req, sourceCode)),
      diagnostics: validation.diagnostics,
    };
  });
}
