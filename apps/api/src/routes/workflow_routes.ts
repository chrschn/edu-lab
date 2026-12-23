import { compilesCpp } from '@edulab/compiler-workers';
import type { BlocklyWorkspaceState } from '@edulab/core-ast';
import {
  generateStackMachineBytecode,
  generateTargetSourceCode,
  parseBlocklyWorkspaceToAst,
  validateProgramAgainstConfiguration,
} from '@edulab/core-ast';
import { getDefaultPlatformId, getPlatformManifest, getVisiblePlatforms } from '@edulab/platforms';
import { ProjectWorkflowRequestSchema } from '@edulab/protocol';
import type {
  CompileTelemetryOutcome,
  CompileTelemetryWorkflow,
  ProjectWorkflowRequest,
  RobotPluginManifest,
} from '@edulab/protocol';
import type { FastifyInstance } from 'fastify';
import { sendError } from '../auth/session.js';
import type { WindowLimit } from '../auth/throttle.js';
import { ROBOT_LINK_COOKIE } from './robot_routes.js';
import type { RouteContext } from './route_context.js';
import { unknownRobotReply } from './route_context.js';

const WORKFLOW_BODY_LIMIT = 512 * 1024;
/** Per-user limits for logged-in students/teachers; IP limits are sized for school NATs. */
const WORKFLOW_USER_AST_LIMIT: WindowLimit = { perMinute: 120, perHour: 2400 };
const WORKFLOW_USER_COMPILE_LIMIT: WindowLimit = { perMinute: 20, perHour: 240 };
const WORKFLOW_USER_NATIVE_COMPILE_LIMIT: WindowLimit = { perMinute: 10, perHour: 120 };
const WORKFLOW_IP_AST_LIMIT: WindowLimit = { perMinute: 600, perHour: 10_000 };
const WORKFLOW_IP_COMPILE_LIMIT: WindowLimit = { perMinute: 120, perHour: 1500 };
const WORKFLOW_IP_NATIVE_COMPILE_LIMIT: WindowLimit = { perMinute: 60, perHour: 600 };

/**
 * Bounds how many C++ compiler-worker slots a single IP or user can occupy simultaneously.
 * Sized for a classroom behind one school NAT while staying below the worker queue (`32`).
 */
export const MAX_CONCURRENT_COMPILES_PER_IP = 20;
const MAX_CONCURRENT_COMPILES_PER_USER = 1;
const MAX_INFLIGHT_KEYS = 10_000;

function tryAcquireSlot(counts: Map<string, number>, key: string, max: number): boolean {
  const active = counts.get(key) ?? 0;
  if (active >= max) return false;
  if (!counts.has(key) && counts.size >= MAX_INFLIGHT_KEYS) return false;
  counts.set(key, active + 1);
  return true;
}

function releaseSlot(counts: Map<string, number>, key: string): void {
  const active = counts.get(key) ?? 0;
  if (active <= 1) counts.delete(key);
  else counts.set(key, active - 1);
}

/** Compiles the source code and queues the binary for the robot with the request's token. */
async function compileAndQueue(
  ctx: RouteContext,
  manifest: RobotPluginManifest,
  req: ProjectWorkflowRequest,
  sourceCode: string,
  signal: AbortSignal,
) {
  const result = await ctx.compiler.compile(
    {
      robot: manifest.id,
      programName: req.programName,
      sourceCode,
      extensionFiles: req.extensionFiles,
    },
    signal,
  );
  if (req.token && result.compiledBase64) {
    const queued = ctx.communicator.queueProgramForToken(req.token, {
      robot: manifest.id,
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
  const inflightByIp = new Map<string, number>();
  const inflightByUser = new Map<string, number>();

  app.get('/api/init', async (request) => {
    const initWait = ctx.throttle.check([
      [`init_tel:${ctx.throttle.ipKey(request.ip)}`, WORKFLOW_IP_AST_LIMIT],
    ]);
    if (initWait === 0) await ctx.telemetry.recordLabLoad(request);
    return {
      version: '1.0.0-edu',
      serverTime: new Date().toISOString(),
      defaultRobot: getDefaultPlatformId(),
      robots: getVisiblePlatforms(),
      chat: {
        enabled: ctx.chatAccess !== undefined,
        access: ctx.chatAccess ?? 'anonymous',
        debug: Boolean(ctx.chatDebug),
        ...(ctx.chatDebug && ctx.productionUrl ? { productionUrl: ctx.productionUrl } : {}),
      },
    };
  });

  // `showsource`, `getsimulationcode`, `compile`, `compilenative`, `run`, `runnative`
  app.post('/api/projectWorkflow', { bodyLimit: WORKFLOW_BODY_LIMIT }, async (request, reply) => {
    const ipKey = ctx.throttle.ipKey(request.ip);
    const httpWait = ctx.throttle.check([[`workflow_http:${ipKey}`, WORKFLOW_IP_AST_LIMIT]]);
    if (httpWait > 0) return sendError(reply, 429, 'too_many_requests', httpWait);

    const parsed = ProjectWorkflowRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        rc: 'error',
        message: parsed.error.message,
        diagnostics: [],
      });
    }

    const req = parsed.data;
    const isNativeCompile = req.workflow === 'compilenative' || req.workflow === 'runnative';
    const isCompile = isNativeCompile || req.workflow === 'compile' || req.workflow === 'run';
    const throttleKeys: Array<[string, WindowLimit]> = [
      [
        `${isNativeCompile ? 'compile_native' : isCompile ? 'compile' : 'workflow'}:${ipKey}`,
        isNativeCompile
          ? WORKFLOW_IP_NATIVE_COMPILE_LIMIT
          : isCompile
            ? WORKFLOW_IP_COMPILE_LIMIT
            : WORKFLOW_IP_AST_LIMIT,
      ],
    ];
    if (request.user) {
      throttleKeys.push([
        `${isNativeCompile ? 'compile_native_user' : isCompile ? 'compile_user' : 'workflow_user'}:${request.user.id}`,
        isNativeCompile
          ? WORKFLOW_USER_NATIVE_COMPILE_LIMIT
          : isCompile
            ? WORKFLOW_USER_COMPILE_LIMIT
            : WORKFLOW_USER_AST_LIMIT,
      ]);
    }
    const wait = ctx.throttle.check(throttleKeys);
    if (wait > 0) return sendError(reply, 429, 'too_many_requests', wait);

    if (
      req.token &&
      !ctx.communicator.verifyLinkSecret(req.token, request.cookies[ROBOT_LINK_COOKIE])
    ) {
      return reply.status(403).send({
        rc: 'error',
        message: 'ROBOT_NOT_CONNECTED',
        sourceCode: '',
        diagnostics: [],
      });
    }

    const manifest = getPlatformManifest(req.robot);
    if (!manifest) {
      return reply.status(404).send(unknownRobotReply(req.robot));
    }

    let acquiredIp = false;
    let acquiredUserId: string | undefined;
    if (isCompile && compilesCpp(manifest.id)) {
      if (!tryAcquireSlot(inflightByIp, ipKey, MAX_CONCURRENT_COMPILES_PER_IP)) {
        return sendError(reply, 429, 'too_many_requests', 2);
      }
      acquiredIp = true;
      if (request.user) {
        if (!tryAcquireSlot(inflightByUser, request.user.id, MAX_CONCURRENT_COMPILES_PER_USER)) {
          releaseSlot(inflightByIp, ipKey);
          return sendError(reply, 429, 'too_many_requests', 2);
        }
        acquiredUserId = request.user.id;
      }
    }

    const controller = new AbortController();
    const onClose = () => {
      if (!reply.raw.writableEnded) controller.abort();
    };
    reply.raw.on('close', onClose);
    if (reply.raw.destroyed) controller.abort();
    const sessionKind = request.user?.kind ?? 'anonymous';
    const recordCompileOutcome = async (
      workflow: CompileTelemetryWorkflow,
      outcome: CompileTelemetryOutcome,
      durationMs: number,
    ) => {
      await ctx.telemetry.recordCompile({
        robot: manifest.id,
        workflow,
        outcome,
        sessionKind,
        durationMs,
        configuration: req.configuration,
      });
    };
    const startedAt = ctx.clock();
    try {
      if (req.workflow === 'compilenative' || req.workflow === 'runnative') {
        const compiled = await compileAndQueue(
          ctx,
          manifest,
          req,
          req.sourceCode ?? '',
          controller.signal,
        );
        const outcome: CompileTelemetryOutcome =
          compiled.rc === 'ok'
            ? 'ok'
            : compiled.message === 'ROBOT_NOT_CONNECTED'
              ? 'robot_not_connected'
              : ((compiled.compileError?.toLowerCase() ?? 'failed') as CompileTelemetryOutcome);
        await recordCompileOutcome(req.workflow, outcome, ctx.clock() - startedAt);
        return {
          ...compiled,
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
        await recordCompileOutcome(req.workflow, 'validation_error', ctx.clock() - startedAt);
        return {
          rc: 'error',
          message: 'Program contains hardware configuration mismatches.',
          sourceCode,
          diagnostics: validation.diagnostics,
        };
      }
      const compiled = await compileAndQueue(ctx, manifest, req, sourceCode, controller.signal);
      const outcome: CompileTelemetryOutcome =
        compiled.rc === 'ok'
          ? 'ok'
          : compiled.message === 'ROBOT_NOT_CONNECTED'
            ? 'robot_not_connected'
            : ((compiled.compileError?.toLowerCase() ?? 'failed') as CompileTelemetryOutcome);
      await recordCompileOutcome(req.workflow, outcome, ctx.clock() - startedAt);
      return {
        ...compiled,
        diagnostics: validation.diagnostics,
      };
    } finally {
      reply.raw.off('close', onClose);
      if (acquiredUserId) releaseSlot(inflightByUser, acquiredUserId);
      if (acquiredIp) releaseSlot(inflightByIp, ipKey);
    }
  });
}
