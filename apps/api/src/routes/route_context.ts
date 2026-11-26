import * as crypto from 'node:crypto';
import type { CompilerSandboxRunner } from '@edulab/compiler-workers';
import { getLoadablePlatforms, getPlatformManifest } from '@edulab/platforms';
import type { ConfigurationModel, RobotId } from '@edulab/protocol';
import { eq } from 'drizzle-orm';
import type { AppDatabase } from '../db/client.js';
import { users } from '../db/schema.js';
import type { RobotCommunicator } from '../services/robot_communicator.js';

/** The services that the route handlers use. */
export interface RouteContext {
  db: AppDatabase;
  compiler: CompilerSandboxRunner;
  communicator: RobotCommunicator;
  /** Who may use the chat buddy, or undefined if it is disabled. */
  chatAccess?: 'anonymous' | 'login';
}

/** The reply to a request for a robot that doesn't exist or is disabled. */
export function unknownRobotReply(robot: string): {
  rc: 'error';
  message: string;
  diagnostics: [];
} {
  return { rc: 'error', message: `Unknown robot platform "${robot}".`, diagnostics: [] };
}

/** Whether a robot exists and is not disabled. */
export function isLoadableRobot(robot: string): boolean {
  return getPlatformManifest(robot) !== undefined;
}

/** The robots that exist and are not disabled. */
export function loadableRobotIds(): RobotId[] {
  return getLoadablePlatforms().map((m) => m.id);
}

/** Whether an account with the ID exists. */
export async function userExists(ctx: RouteContext, id: string): Promise<boolean> {
  const found = await ctx.db.select({ id: users.id }).from(users).where(eq(users.id, id));
  return found.length > 0;
}

/** The hash under which a configuration is stored, like the legacy `CONFIGURATION_HASH`. */
export function configurationHash(configuration: ConfigurationModel): string {
  return crypto.createHash('sha256').update(JSON.stringify(configuration)).digest('hex');
}
