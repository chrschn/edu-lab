/** Enforces the 36-month inactive account TTL with 30-day and 7-day warning emails. */
import type { LocaleCode } from '@edulab/protocol';
import { eq, isNull, sql } from 'drizzle-orm';
import type { AppDatabase } from '../db/client.js';
import { users } from '../db/schema.js';
import type { Mailer, MailRecipient } from '../mail/mailer.js';
import { composeInactivityMail } from '../mail/mailer.js';

const DAY_MS = 24 * 60 * 60 * 1000;
export const INACTIVITY_TTL_MONTHS = 36;
export const INACTIVITY_WARN_30D_MS = 30 * DAY_MS;
export const INACTIVITY_WARN_7D_MS = 7 * DAY_MS;

export interface InactivitySweepResult {
  warned30d: number;
  warned7d: number;
  deleted: number;
  emailsSent: number;
  mailFailures: number;
}

/** Shifts a UTC timestamp by `months`, clamping the day of month to avoid overflow. */
export function addUtcMonths(date: Date, months: number): Date {
  const result = new Date(date.getTime());
  const targetDay = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);
  const daysInMonth = new Date(
    Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0),
  ).getUTCDate();
  result.setUTCDate(Math.min(targetDay, daysInMonth));
  return result;
}

function recipientOf(ageConfirmed16: boolean): MailRecipient {
  return ageConfirmed16 ? 'user' : 'parents';
}

/**
 * Warns own accounts approaching 36 months of inactivity (30 d and 7 d ahead for verified emails)
 * and deletes expired accounts (cascading to programs, groups, and members), sending a final
 * confirmation email when a verified address was on file.
 */
export async function sweepInactiveAccounts(
  db: AppDatabase,
  mailer: Mailer,
  now: Date = new Date(),
  defaultLocale: LocaleCode = 'de',
): Promise<InactivitySweepResult> {
  const result: InactivitySweepResult = {
    warned30d: 0,
    warned7d: 0,
    deleted: 0,
    emailsSent: 0,
    mailFailures: 0,
  };
  const warnCutoff = new Date(
    addUtcMonths(now, -INACTIVITY_TTL_MONTHS).getTime() + INACTIVITY_WARN_30D_MS,
  );
  const lastActiveSql = sql<Date>`COALESCE(${users.lastSeenAt}, ${users.lastLoginAt}, ${users.createdAt})`;

  const candidates = await db
    .select({
      id: users.id,
      account: users.account,
      email: users.email,
      emailVerifiedAt: users.emailVerifiedAt,
      ageConfirmed16: users.ageConfirmed16,
      inactivityWarning: users.inactivityWarning,
      locale: users.locale,
      lastSeenAt: users.lastSeenAt,
      lastLoginAt: users.lastLoginAt,
      createdAt: users.createdAt,
    })
    .from(users)
    .where(sql`${isNull(users.userGroupId)} AND ${lastActiveSql} <= ${warnCutoff}`);

  const sendLifecycleMail = async (
    to: string,
    stage: 'warn_30d' | 'warn_7d' | 'deleted',
    ageConfirmed16: boolean,
    account: string,
    userLocale: LocaleCode | null,
  ): Promise<boolean> => {
    try {
      const mail = await composeInactivityMail(
        stage,
        recipientOf(ageConfirmed16),
        userLocale ?? defaultLocale,
        {
          account,
          publicBaseUrl: mailer.publicBaseUrl,
        },
      );
      await mailer.send({ to, ...mail });
      result.emailsSent++;
      return true;
    } catch (error) {
      result.mailFailures++;
      console.error(`Failed to send inactivity ${stage} email for account ${account}:`, error);
      return false;
    }
  };

  for (const row of candidates) {
    const lastActive = row.lastSeenAt ?? row.lastLoginAt ?? row.createdAt;
    const expiresAtMs = addUtcMonths(lastActive, INACTIVITY_TTL_MONTHS).getTime();
    const nowMs = now.getTime();
    const hasVerifiedEmail = Boolean(row.email && row.emailVerifiedAt !== null);

    if (nowMs >= expiresAtMs) {
      // Never delete a verified account without first delivering its final 7-day warning.
      if (hasVerifiedEmail && row.inactivityWarning !== '7d' && row.email) {
        if (
          await sendLifecycleMail(row.email, 'warn_7d', row.ageConfirmed16, row.account, row.locale)
        ) {
          await db.update(users).set({ inactivityWarning: '7d' }).where(eq(users.id, row.id));
          result.warned7d++;
        }
        continue;
      }
      const deleted = await db
        .delete(users)
        .where(eq(users.id, row.id))
        .returning({ id: users.id });
      if (deleted.length === 0) continue;
      result.deleted++;
      if (hasVerifiedEmail && row.email) {
        await sendLifecycleMail(row.email, 'deleted', row.ageConfirmed16, row.account, row.locale);
      }
      continue;
    }

    if (!hasVerifiedEmail || !row.email) continue;

    if (nowMs >= expiresAtMs - INACTIVITY_WARN_7D_MS) {
      if (row.inactivityWarning !== '7d') {
        if (
          await sendLifecycleMail(row.email, 'warn_7d', row.ageConfirmed16, row.account, row.locale)
        ) {
          await db.update(users).set({ inactivityWarning: '7d' }).where(eq(users.id, row.id));
          result.warned7d++;
        }
      }
    } else if (nowMs >= expiresAtMs - INACTIVITY_WARN_30D_MS) {
      if (row.inactivityWarning === null) {
        if (
          await sendLifecycleMail(
            row.email,
            'warn_30d',
            row.ageConfirmed16,
            row.account,
            row.locale,
          )
        ) {
          await db.update(users).set({ inactivityWarning: '30d' }).where(eq(users.id, row.id));
          result.warned30d++;
        }
      }
    }
  }

  return result;
}
