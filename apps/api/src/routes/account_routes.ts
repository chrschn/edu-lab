import * as crypto from 'node:crypto';
import type { SessionUser } from '@edulab/protocol';
import {
  ChangeEmailRequestSchema,
  ChangePasswordRequestSchema,
  DeleteAccountRequestSchema,
  ForgotPasswordRequestSchema,
  LoginRequestSchema,
  ResetPasswordRequestSchema,
  SignUpRequestSchema,
  VerifyEmailRequestSchema,
} from '@edulab/protocol';
import { and, eq, gt, isNull, lt, sql } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { hashPassword, verifyDummyPassword, verifyPassword } from '../auth/password.js';
import type { AuthUser } from '../auth/session.js';
import {
  acceptLanguageLocale,
  endAllSessions,
  endSession,
  hashToken,
  randomToken,
  requireUser,
  sendError,
  startSession,
} from '../auth/session.js';
import type { WindowLimit } from '../auth/throttle.js';
import { isUniqueViolation } from '../db/client.js';
import { accountTokens, users } from '../db/schema.js';
import type { MailRecipient } from '../mail/mailer.js';
import { composeMail } from '../mail/mailer.js';
import type { RouteContext } from './route_context.js';
import { requestLocale } from './route_context.js';

const HOUR_MS = 60 * 60 * 1000;
const VERIFY_LIFETIME_MS = 48 * HOUR_MS;
const RESET_LIFETIME_MS = HOUR_MS;
/** Wrong reset codes before a code stops working. */
const MAX_CODE_ATTEMPTS = 5;

/** Failed logins per account, and requests per IP; a whole class may share one address. */
const LOGIN_ACCOUNT_IP_LIMIT: WindowLimit = { perMinute: 5, perHour: 30 };
const LOGIN_ACCOUNT_GLOBAL_LIMIT: WindowLimit = { perMinute: 30, perHour: 150 };
const LOGIN_IP_LIMIT: WindowLimit = { perMinute: 60, perHour: 600 };
const LOGIN_NET_LIMIT: WindowLimit = { perMinute: 300, perHour: 2_000 };
const SIGN_UP_IP_LIMIT: WindowLimit = { perMinute: 10, perHour: 60 };
const SIGN_UP_NET_LIMIT: WindowLimit = { perMinute: 30, perHour: 200 };
const MAIL_ACCOUNT_LIMIT: WindowLimit = { perMinute: 2, perHour: 6 };
const MAIL_IP_LIMIT: WindowLimit = { perMinute: 10, perHour: 60 };
const MAIL_RECIPIENT_LIMIT: WindowLimit = { perMinute: 3, perHour: 10 };
const SENSITIVE_ACCOUNT_LIMIT: WindowLimit = { perMinute: 5, perHour: 30 };

function mailRecipientKey(email: string): string {
  return `mail_to:${hashToken(email.trim().toLowerCase())}`;
}

/** The protocol's view of a logged-in user. */
export function sessionUser(user: AuthUser): SessionUser {
  return {
    id: user.id,
    account: user.account,
    kind: user.kind,
    email: user.email,
    emailVerified: user.emailVerified,
    ageConfirmed16: user.ageConfirmed16,
    group: user.group,
  };
}

/** The own account (not a group member) named `account`, ignoring case. */
async function findOwnAccount(ctx: RouteContext, account: string) {
  const [user] = await ctx.db
    .select()
    .from(users)
    .where(and(isNull(users.userGroupId), sql`lower(${users.account}) = lower(${account})`));
  return user;
}

/** Whom an account's mails go to: without the age confirmation, the address is the parents'. */
function recipientOf(user: { ageConfirmed16: boolean }): MailRecipient {
  return user.ageConfirmed16 ? 'user' : 'parents';
}

/** Sends a link to confirm `email`, replacing earlier links of the user. */
async function sendVerificationMail(
  ctx: RouteContext,
  request: FastifyRequest,
  user: { id: string; account: string; ageConfirmed16: boolean },
  email: string,
): Promise<void> {
  const token = randomToken();
  await ctx.db
    .delete(accountTokens)
    .where(and(eq(accountTokens.userId, user.id), eq(accountTokens.purpose, 'verify_email')));
  await ctx.db.insert(accountTokens).values({
    userId: user.id,
    purpose: 'verify_email',
    tokenHash: hashToken(token),
    email,
    expiresAt: new Date(ctx.clock() + VERIFY_LIFETIME_MS),
  });
  const link = `${ctx.mailer.publicBaseUrl}/verify?token=${token}`;
  const mail = await composeMail('verify', recipientOf(user), requestLocale(request), {
    account: user.account,
    link,
    publicBaseUrl: ctx.mailer.publicBaseUrl,
  });
  await ctx.mailer.send({ to: email, ...mail });
}

/** The reply to a request over its limit, or undefined if it may go on. */
function throttled(
  ctx: RouteContext,
  reply: FastifyReply,
  keys: Array<[string, WindowLimit]>,
): FastifyReply | undefined {
  const wait = ctx.throttle.check(keys);
  return wait > 0 ? sendError(reply, 429, 'too_many_requests', wait) : undefined;
}

const BOOT_TELEMETRY_IP_LIMIT: WindowLimit = { perMinute: 600, perHour: 10_000 };

/** Sign-up, login, email verification, password reset and account deletion (`/api/account`). */
export function registerAccountRoutes(app: FastifyInstance, ctx: RouteContext): void {
  app.get('/api/account/me', async (request) => {
    const bootWait = ctx.throttle.check([
      [`boot_tel:${ctx.throttle.ipKey(request.ip)}`, BOOT_TELEMETRY_IP_LIMIT],
    ]);
    if (bootWait === 0) await ctx.telemetry.recordBoot(request);
    return {
      rc: 'ok',
      user: request.user ? sessionUser(request.user) : null,
      ...(ctx.chatDebug ? { chatDebug: true, productionUrl: ctx.productionUrl } : {}),
    };
  });

  app.post('/api/account/signup', async (request, reply) => {
    const body = SignUpRequestSchema.parse(request.body);
    const signupKeys: Array<[string, WindowLimit]> = [
      [`signup:${ctx.throttle.ipKey(request.ip)}`, SIGN_UP_IP_LIMIT],
      [`signup:${ctx.throttle.coarseIpKey(request.ip)}`, SIGN_UP_NET_LIMIT],
    ];
    if (body.email) signupKeys.push([mailRecipientKey(body.email), MAIL_RECIPIENT_LIMIT]);
    const limited = throttled(ctx, reply, signupKeys);
    if (limited) return limited;
    if (await findOwnAccount(ctx, body.account)) {
      return sendError(reply, 409, 'account_taken');
    }
    let created: typeof users.$inferSelect;
    try {
      const [row] = await ctx.db
        .insert(users)
        .values({
          account: body.account,
          passwordHash: await hashPassword(body.password),
          email: body.email ?? null,
          ageConfirmed16: body.ageConfirmed16,
        })
        .returning();
      created = row;
    } catch (error) {
      if (isUniqueViolation(error)) return sendError(reply, 409, 'account_taken');
      throw error;
    }
    if (body.email) {
      try {
        await sendVerificationMail(ctx, request, created, body.email);
      } catch (error) {
        request.log.error(error);
        console.error(error);
      }
    }
    await startSession(ctx.db, reply, {
      userId: created.id,
      kind: 'account',
      persistent: true,
      now: ctx.clock(),
      secure: ctx.secureCookies,
      previousSessionHash: request.user?.sessionHash,
      locale: acceptLanguageLocale(request.headers['accept-language']),
    });
    await ctx.telemetry.recordEvent(created.ageConfirmed16 ? 'signup_16plus' : 'signup_under16');
    return {
      rc: 'ok',
      user: {
        id: created.id,
        account: created.account,
        kind: 'account',
        email: created.email,
        emailVerified: false,
        ageConfirmed16: created.ageConfirmed16,
        group: null,
      },
    };
  });

  app.post('/api/account/login', async (request, reply) => {
    const body = LoginRequestSchema.parse(request.body);
    const ipKey = ctx.throttle.ipKey(request.ip);
    const lowerAccount = body.account.toLowerCase();
    const keys: Array<[string, WindowLimit]> = [
      [`login:${lowerAccount}:${ipKey}`, LOGIN_ACCOUNT_IP_LIMIT],
      [`login_global:${lowerAccount}`, LOGIN_ACCOUNT_GLOBAL_LIMIT],
      [`login:${ipKey}`, LOGIN_IP_LIMIT],
      [`login:${ctx.throttle.coarseIpKey(request.ip)}`, LOGIN_NET_LIMIT],
    ];
    // Reserve before awaiting scrypt so parallel bursts cannot bypass the limit.
    const reservation = ctx.throttle.reserve(keys);
    if (reservation.wait > 0) return sendError(reply, 429, 'too_many_requests', reservation.wait);

    const user = await findOwnAccount(ctx, body.account);
    if (!user) {
      // Avoid timing side-channel attacks: spend the same time for non-existing users.
      await verifyDummyPassword(body.password);
      await ctx.telemetry.recordEvent('login_account_failed');
      return sendError(reply, 401, 'invalid_credentials');
    }
    const verification = await verifyPassword(body.password, user.passwordHash, user.legacySaltHex);
    if (!verification.valid) {
      await ctx.telemetry.recordEvent('login_account_failed');
      return sendError(reply, 401, 'invalid_credentials');
    }
    // Only failures stay counted, so a class logging in at once isn't locked out.
    reservation.release();
    // Migrated `scrypt-over-sha1` accounts are upgraded to plain `scrypt`.
    if (verification.needsRehashUpgrade) {
      await ctx.db
        .update(users)
        .set({
          passwordHash: await hashPassword(body.password),
          legacySaltHex: null,
          hashAlgorithm: 'scrypt',
        })
        .where(eq(users.id, user.id));
    }
    await startSession(ctx.db, reply, {
      userId: user.id,
      kind: 'account',
      persistent: body.remember,
      now: ctx.clock(),
      secure: ctx.secureCookies,
      previousSessionHash: request.user?.sessionHash,
      locale: acceptLanguageLocale(request.headers['accept-language']),
    });
    await ctx.telemetry.recordEvent('login_account_ok');
    return {
      rc: 'ok',
      user: {
        id: user.id,
        account: user.account,
        kind: 'account',
        email: user.email,
        emailVerified: user.emailVerifiedAt !== null,
        ageConfirmed16: user.ageConfirmed16,
        group: null,
      },
    };
  });

  app.post('/api/account/logout', async (request, reply) => {
    await endSession(ctx.db, request, reply, ctx.secureCookies);
    return { rc: 'ok' };
  });

  app.post('/api/account/email', async (request, reply) => {
    const user = requireUser(request, reply);
    if (!user) return reply;
    if (user.kind !== 'account') return sendError(reply, 403, 'forbidden');
    const body = ChangeEmailRequestSchema.parse(request.body);
    const limited = throttled(ctx, reply, [
      [`mail:${user.id}`, MAIL_ACCOUNT_LIMIT],
      [`mail:${ctx.throttle.ipKey(request.ip)}`, MAIL_IP_LIMIT],
      [`password:${user.id}`, SENSITIVE_ACCOUNT_LIMIT],
    ]);
    if (limited) return limited;
    const [row] = await ctx.db.select().from(users).where(eq(users.id, user.id));
    if (
      !row ||
      !(await verifyPassword(body.currentPassword, row.passwordHash, row.legacySaltHex)).valid
    ) {
      return sendError(reply, 401, 'invalid_credentials');
    }
    // The confirmation only ever turns on, and from then on the address is the user's own.
    const ageConfirmed16 = user.ageConfirmed16 || body.ageConfirmed16 === true;
    // Turning an under-16 parents' address into a 16+ own address must be re-verified.
    const ageChanged = ageConfirmed16 !== user.ageConfirmed16;
    const changed = body.email !== user.email || !user.emailVerified || ageChanged;
    if (changed) {
      const recipientLimited = throttled(ctx, reply, [
        [mailRecipientKey(body.email), MAIL_RECIPIENT_LIMIT],
      ]);
      if (recipientLimited) return recipientLimited;
      try {
        await sendVerificationMail(ctx, request, { ...user, ageConfirmed16 }, body.email);
      } catch (error) {
        // Keep the existing verified address intact when SMTP delivery fails.
        await ctx.db
          .delete(accountTokens)
          .where(and(eq(accountTokens.userId, user.id), eq(accountTokens.purpose, 'verify_email')));
        throw error;
      }
      await ctx.db
        .update(users)
        .set({ email: body.email, ageConfirmed16, emailVerifiedAt: null })
        .where(eq(users.id, user.id));
    }
    return { rc: 'ok' };
  });

  app.post('/api/account/verify', async (request, reply) => {
    const body = VerifyEmailRequestSchema.parse(request.body);
    const limited = throttled(ctx, reply, [
      [`verify:${ctx.throttle.ipKey(request.ip)}`, LOGIN_IP_LIMIT],
      [`verify:${ctx.throttle.coarseIpKey(request.ip)}`, LOGIN_NET_LIMIT],
    ]);
    if (limited) return limited;
    const [token] = await ctx.db
      .select()
      .from(accountTokens)
      .where(
        and(
          eq(accountTokens.tokenHash, hashToken(body.token)),
          eq(accountTokens.purpose, 'verify_email'),
          gt(accountTokens.expiresAt, new Date(ctx.clock())),
        ),
      );
    if (!token) return sendError(reply, 400, 'invalid_token');
    await ctx.db.delete(accountTokens).where(eq(accountTokens.id, token.id));
    // The link confirms only the address it was sent to.
    const verified = await ctx.db
      .update(users)
      .set({ emailVerifiedAt: new Date(ctx.clock()) })
      .where(and(eq(users.id, token.userId), eq(users.email, token.email ?? '')))
      .returning({ id: users.id });
    if (verified.length === 0) return sendError(reply, 400, 'invalid_token');
    await ctx.telemetry.recordEvent('email_verified');
    return { rc: 'ok' };
  });

  app.post('/api/account/password', async (request, reply) => {
    const user = requireUser(request, reply);
    if (!user) return reply;
    if (user.kind !== 'account') return sendError(reply, 403, 'forbidden');
    const body = ChangePasswordRequestSchema.parse(request.body);
    const limited = throttled(ctx, reply, [[`password:${user.id}`, SENSITIVE_ACCOUNT_LIMIT]]);
    if (limited) return limited;
    const [row] = await ctx.db.select().from(users).where(eq(users.id, user.id));
    if (
      !row ||
      !(await verifyPassword(body.currentPassword, row.passwordHash, row.legacySaltHex)).valid
    ) {
      return sendError(reply, 401, 'invalid_credentials');
    }
    await ctx.db
      .update(users)
      .set({
        passwordHash: await hashPassword(body.newPassword),
        legacySaltHex: null,
        hashAlgorithm: 'scrypt',
      })
      .where(eq(users.id, user.id));
    await endAllSessions(ctx.db, user.id, user.sessionHash);
    return { rc: 'ok' };
  });

  app.post('/api/account/forgot', async (request, reply) => {
    const body = ForgotPasswordRequestSchema.parse(request.body);
    const limited = throttled(ctx, reply, [
      [`forgot:${body.account.toLowerCase()}`, MAIL_ACCOUNT_LIMIT],
      [`forgot:${ctx.throttle.ipKey(request.ip)}`, MAIL_IP_LIMIT],
    ]);
    if (limited) return limited;
    // The reply is the same whether or not the account exists and has a verified address.
    const user = await findOwnAccount(ctx, body.account);
    if (!user?.email) return { rc: 'ok' };
    if (ctx.throttle.check([[mailRecipientKey(user.email), MAIL_RECIPIENT_LIMIT]]) > 0) {
      return { rc: 'ok' };
    }
    // An unverified address gets its link again, so its owner can confirm it and then reset.
    if (!user.emailVerifiedAt) {
      const token = randomToken();
      await ctx.db
        .delete(accountTokens)
        .where(and(eq(accountTokens.userId, user.id), eq(accountTokens.purpose, 'verify_email')));
      await ctx.db.insert(accountTokens).values({
        userId: user.id,
        purpose: 'verify_email',
        tokenHash: hashToken(token),
        email: user.email,
        expiresAt: new Date(ctx.clock() + VERIFY_LIFETIME_MS),
      });
      const mail = await composeMail('verify', recipientOf(user), requestLocale(request), {
        account: user.account,
        link: `${ctx.mailer.publicBaseUrl}/verify?token=${token}`,
        publicBaseUrl: ctx.mailer.publicBaseUrl,
      });
      void ctx.mailer.send({ to: user.email, ...mail }).catch((error: unknown) => {
        request.log.error(error);
        console.error(error);
      });
      return { rc: 'ok' };
    }

    const token = randomToken();
    const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
    await ctx.db
      .delete(accountTokens)
      .where(and(eq(accountTokens.userId, user.id), eq(accountTokens.purpose, 'reset_password')));
    const [created] = await ctx.db
      .insert(accountTokens)
      .values({
        userId: user.id,
        purpose: 'reset_password',
        tokenHash: hashToken(token),
        expiresAt: new Date(ctx.clock() + RESET_LIFETIME_MS),
      })
      .returning({ id: accountTokens.id });
    // The code is short, so its hash is salted with the token's ID.
    await ctx.db
      .update(accountTokens)
      .set({ codeHash: hashToken(`${created.id}:${code}`) })
      .where(eq(accountTokens.id, created.id));
    const mail = await composeMail('reset', recipientOf(user), requestLocale(request), {
      account: user.account,
      link: `${ctx.mailer.publicBaseUrl}/reset?token=${token}`,
      publicBaseUrl: ctx.mailer.publicBaseUrl,
      code,
    });
    void ctx.mailer.send({ to: user.email, ...mail }).catch((error: unknown) => {
      request.log.error(error);
      console.error(error);
    });
    return { rc: 'ok' };
  });

  app.post('/api/account/reset', async (request, reply) => {
    const body = ResetPasswordRequestSchema.parse(request.body);
    const now = new Date(ctx.clock());
    const unexpired = and(
      eq(accountTokens.purpose, 'reset_password'),
      gt(accountTokens.expiresAt, now),
    );

    let userId: string | undefined;
    if ('token' in body) {
      const limited = throttled(ctx, reply, [
        [`reset_tok:${ctx.throttle.ipKey(request.ip)}`, LOGIN_IP_LIMIT],
        [`reset_tok:${ctx.throttle.coarseIpKey(request.ip)}`, LOGIN_NET_LIMIT],
      ]);
      if (limited) return limited;
      // The 256-bit link token is not invalidated by failed 6-digit code guesses.
      const [token] = await ctx.db
        .select()
        .from(accountTokens)
        .where(and(unexpired, eq(accountTokens.tokenHash, hashToken(body.token))));
      userId = token?.userId;
    } else {
      const keys: Array<[string, WindowLimit]> = [
        [`reset:${body.account.toLowerCase()}`, LOGIN_ACCOUNT_IP_LIMIT],
        [`reset:${ctx.throttle.ipKey(request.ip)}`, LOGIN_IP_LIMIT],
        [`reset:${ctx.throttle.coarseIpKey(request.ip)}`, LOGIN_NET_LIMIT],
      ];
      const limited = throttled(ctx, reply, keys);
      if (limited) return limited;
      const user = await findOwnAccount(ctx, body.account);
      // Increment attempts atomically before comparing so parallel bursts cannot exceed the cap.
      const [token] = user
        ? await ctx.db
            .update(accountTokens)
            .set({ attempts: sql`${accountTokens.attempts} + 1` })
            .where(
              and(
                unexpired,
                eq(accountTokens.userId, user.id),
                lt(accountTokens.attempts, MAX_CODE_ATTEMPTS),
              ),
            )
            .returning()
        : [];
      if (token?.codeHash) {
        const expected = Buffer.from(token.codeHash, 'utf8');
        const actual = Buffer.from(hashToken(`${token.id}:${body.code}`), 'utf8');
        if (expected.length === actual.length && crypto.timingSafeEqual(expected, actual)) {
          userId = token.userId;
        }
      }
    }
    if (!userId) return sendError(reply, 400, 'invalid_token');

    await ctx.db
      .update(users)
      .set({
        passwordHash: await hashPassword(body.password),
        legacySaltHex: null,
        hashAlgorithm: 'scrypt',
      })
      .where(eq(users.id, userId));
    await ctx.db
      .delete(accountTokens)
      .where(and(eq(accountTokens.userId, userId), eq(accountTokens.purpose, 'reset_password')));
    await endAllSessions(ctx.db, userId);
    // With the code, the user is in the lab's tab and is logged in there right away.
    if (!('token' in body)) {
      await startSession(ctx.db, reply, {
        userId,
        kind: 'account',
        persistent: true,
        now: ctx.clock(),
        secure: ctx.secureCookies,
        locale: acceptLanguageLocale(request.headers['accept-language']),
      });
    }
    await ctx.telemetry.recordEvent('password_reset_ok');
    return { rc: 'ok' };
  });

  app.delete('/api/account', async (request, reply) => {
    const user = requireUser(request, reply);
    if (!user) return reply;
    if (user.kind !== 'account') return sendError(reply, 403, 'forbidden');
    const body = DeleteAccountRequestSchema.parse(request.body);
    const limited = throttled(ctx, reply, [[`delete:${user.id}`, SENSITIVE_ACCOUNT_LIMIT]]);
    if (limited) return limited;
    const [row] = await ctx.db.select().from(users).where(eq(users.id, user.id));
    if (!row || !(await verifyPassword(body.password, row.passwordHash, row.legacySaltHex)).valid) {
      return sendError(reply, 401, 'invalid_credentials');
    }
    // Sessions, programs, configurations, groups and their members go with it.
    await ctx.db.delete(users).where(eq(users.id, user.id));
    await endSession(ctx.db, request, reply);
    await ctx.telemetry.recordEvent('account_deleted');
    return { rc: 'ok' };
  });
}
