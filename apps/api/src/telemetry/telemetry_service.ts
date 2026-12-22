/** Records consent-free (Tier 1) daily UTC aggregate counters from functional requests. */
import type {
  CompileTelemetryOutcome,
  CompileTelemetryWorkflow,
  ConfigurationModel,
  RobotId,
  RobotLinkTelemetryEvent,
  TelemetryEvent,
  TelemetrySessionKind,
} from '@edulab/protocol';
import { ComponentTypeSchema } from '@edulab/protocol';
import { sql } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import type { AppDatabase } from '../db/client.js';
import {
  telemetryClientEnv,
  telemetryCompileComponents,
  telemetryCompiles,
  telemetryEntries,
  telemetryEvents,
  telemetryLabLoads,
  telemetryRobotLinks,
} from '../db/schema.js';
import { requestLocale } from '../routes/route_context.js';
import { classifyUserAgent, extractRefererContext } from './client_meta.js';
import { countryOfIp } from './geoip.js';

export interface CompileTelemetryRecord {
  robot: RobotId;
  workflow: CompileTelemetryWorkflow;
  outcome: CompileTelemetryOutcome;
  sessionKind: TelemetrySessionKind;
  durationMs: number;
  configuration?: ConfigurationModel;
}

export class TelemetryService {
  constructor(
    private readonly db: AppDatabase,
    private readonly clock: () => number = Date.now,
    private readonly lookupCountry: (ip: string) => string = countryOfIp,
  ) {}

  private day(): string {
    return new Date(this.clock()).toISOString().slice(0, 10);
  }

  /** Records an SPA boot entry and client environment from `/api/account/me`. */
  async recordBoot(request: FastifyRequest): Promise<void> {
    const day = this.day();
    const sessionKind: TelemetrySessionKind = request.user?.kind ?? 'anonymous';
    const ua = classifyUserAgent(request.headers['user-agent']);
    const ref = extractRefererContext(request.headers.referer, requestLocale(request));
    const country = this.lookupCountry(request.ip);

    await this.safely(async () => {
      await this.db
        .insert(telemetryEntries)
        .values({
          day,
          entryKind: ref.entryKind,
          locale: ref.locale,
          sessionKind,
          isBot: ua.isBot,
          loads: 1,
        })
        .onConflictDoUpdate({
          target: [
            telemetryEntries.day,
            telemetryEntries.entryKind,
            telemetryEntries.locale,
            telemetryEntries.sessionKind,
            telemetryEntries.isBot,
          ],
          set: { loads: sql`${telemetryEntries.loads} + 1` },
        });
      await this.db
        .insert(telemetryClientEnv)
        .values({
          day,
          country,
          browser: ua.browser,
          os: ua.os,
          isBot: ua.isBot,
          loads: 1,
        })
        .onConflictDoUpdate({
          target: [
            telemetryClientEnv.day,
            telemetryClientEnv.country,
            telemetryClientEnv.browser,
            telemetryClientEnv.os,
            telemetryClientEnv.isBot,
          ],
          set: { loads: sql`${telemetryClientEnv.loads} + 1` },
        });
    });
  }

  /** Records a lab workspace load from `/api/init`. */
  async recordLabLoad(request: FastifyRequest): Promise<void> {
    const day = this.day();
    const sessionKind: TelemetrySessionKind = request.user?.kind ?? 'anonymous';
    const ua = classifyUserAgent(request.headers['user-agent']);
    const ref = extractRefererContext(request.headers.referer, requestLocale(request));

    await this.safely(async () => {
      await this.db
        .insert(telemetryLabLoads)
        .values({
          day,
          robot: ref.robot,
          preset: ref.preset,
          tier: ref.tier,
          locale: ref.locale,
          sessionKind,
          isBot: ua.isBot,
          loads: 1,
        })
        .onConflictDoUpdate({
          target: [
            telemetryLabLoads.day,
            telemetryLabLoads.robot,
            telemetryLabLoads.preset,
            telemetryLabLoads.tier,
            telemetryLabLoads.locale,
            telemetryLabLoads.sessionKind,
            telemetryLabLoads.isBot,
          ],
          set: { loads: sql`${telemetryLabLoads.loads} + 1` },
        });
    });
  }

  /** Records a compile attempt, outcome, duration, and configured hardware components. */
  async recordCompile(record: CompileTelemetryRecord): Promise<void> {
    const day = this.day();
    const durationMs = Math.max(0, Math.round(record.durationMs));
    await this.safely(async () => {
      await this.db
        .insert(telemetryCompiles)
        .values({
          day,
          robot: record.robot,
          workflow: record.workflow,
          outcome: record.outcome,
          sessionKind: record.sessionKind,
          attempts: 1,
          totalDurationMs: durationMs,
          maxDurationMs: durationMs,
        })
        .onConflictDoUpdate({
          target: [
            telemetryCompiles.day,
            telemetryCompiles.robot,
            telemetryCompiles.workflow,
            telemetryCompiles.outcome,
            telemetryCompiles.sessionKind,
          ],
          set: {
            attempts: sql`${telemetryCompiles.attempts} + 1`,
            totalDurationMs: sql`${telemetryCompiles.totalDurationMs} + ${durationMs}`,
            maxDurationMs: sql`GREATEST(${telemetryCompiles.maxDurationMs}, ${durationMs})`,
          },
        });
      if (!record.configuration) return;
      const counts = new Map<string, number>();
      for (const component of Object.values(record.configuration.components)) {
        if (!ComponentTypeSchema.safeParse(component.componentType).success) continue;
        counts.set(component.componentType, (counts.get(component.componentType) ?? 0) + 1);
      }
      for (const [componentType, instances] of counts) {
        await this.db
          .insert(telemetryCompileComponents)
          .values({
            day,
            robot: record.robot,
            componentType,
            compiles: 1,
            instances,
          })
          .onConflictDoUpdate({
            target: [
              telemetryCompileComponents.day,
              telemetryCompileComponents.robot,
              telemetryCompileComponents.componentType,
            ],
            set: {
              compiles: sql`${telemetryCompileComponents.compiles} + 1`,
              instances: sql`${telemetryCompileComponents.instances} + ${instances}`,
            },
          });
      }
    });
  }

  /** Records a token-daemon pairing, download, or exit-status event. */
  async recordRobotLink(robot: RobotId | 'unknown', event: RobotLinkTelemetryEvent): Promise<void> {
    const day = this.day();
    await this.safely(async () => {
      await this.db
        .insert(telemetryRobotLinks)
        .values({ day, robot, event, occurrences: 1 })
        .onConflictDoUpdate({
          target: [telemetryRobotLinks.day, telemetryRobotLinks.robot, telemetryRobotLinks.event],
          set: { occurrences: sql`${telemetryRobotLinks.occurrences} + 1` },
        });
    });
  }

  /** Records a discrete server-side account, classroom, cloud, or migration event. */
  async recordEvent(event: TelemetryEvent, robot: RobotId | '' = ''): Promise<void> {
    const day = this.day();
    await this.safely(async () => {
      await this.db
        .insert(telemetryEvents)
        .values({ day, event, robot, occurrences: 1 })
        .onConflictDoUpdate({
          target: [telemetryEvents.day, telemetryEvents.event, telemetryEvents.robot],
          set: { occurrences: sql`${telemetryEvents.occurrences} + 1` },
        });
    });
  }

  private async safely(fn: () => Promise<void>): Promise<void> {
    try {
      await fn();
    } catch (error) {
      console.error('Telemetry recording failed:', error);
    }
  }
}
