/** Login sessions in an `HttpOnly` cookie, set only at login; the table keeps the token's hash. */
import * as crypto from 'node:crypto';
import cookie from '@fastify/cookie';
import { findSupportedLocale } from '@edulab/i18n';
import type { AccountErrorCode, LocaleCode, SessionKind } from '@edulab/protocol';
import { canOwnGroups } from '@edulab/protocol';
import { and, eq, inArray, isNull, lt, lte, ne, or } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { AppDatabase } from '../db/client.js';
import { accountTokens, sessions, userGroups, users } from '../db/schema.js';

export const SESSION_COOKIE = 'edu_session';
export const HOST_SESSION_COOKIE = '__Host-edu_session';

/** Cookie name for the current security mode: `__Host-` requires `Secure` and `Path=/`. */
export function sessionCookieName(secure: boolean): string {
  return secure ? HOST_SESSION_COOKIE : SESSION_COOKIE;
}

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** How long sessions last: "Remember me" slides, the others end at a fixed time. */
export const SESSION_LIFETIME_MS = {
  persistent: 30 * DAY_MS,
  browser: 12 * HOUR_MS,
  group: 2 * HOUR_MS,
};

/** The logged-in user of a request. */
export interface AuthUser {
  id: string;
  account: string;
  kind: SessionKind;
  email: string | null;
  emailVerified: boolean;
  ageConfirmed16: boolean;
  group: { id: string; name: string; classCode: string } | null;
  /** The SHA-256 of the session's token. */
  sessionHash: string;
}

declare module 'fastify' {
  interface FastifyRequest {
    user: AuthUser | null;
  }
}

export interface SessionOptions {
  /** Whether cookies need HTTPS; browsers treat `http://localhost` as secure too. */
  secureCookies: boolean;
  clock?: () => number;
}

/** Returns the SHA-256 of a token as hex. */
export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

/** Returns a random token for links and cookies. */
export function randomToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

/** Starts a session for `userId` and sets its cookie, ending any prior session first. */
export async function startSession(
  db: AppDatabase,
  reply: FastifyReply,
  options: {
    userId: string;
    kind: SessionKind;
    persistent: boolean;
    now: number;
    secure: boolean;
    previousSessionHash?: string;
    locale?: LocaleCode;
  },
): Promise<void> {
  if (options.previousSessionHash) {
    await db.delete(sessions).where(eq(sessions.tokenHash, options.previousSessionHash));
  }
  const token = randomToken();
  const persistent = options.kind === 'account' && options.persistent;
  const lifetime = persistent
    ? SESSION_LIFETIME_MS.persistent
    : options.kind === 'group'
      ? SESSION_LIFETIME_MS.group
      : SESSION_LIFETIME_MS.browser;
  await db.insert(sessions).values({
    tokenHash: hashToken(token),
    userId: options.userId,
    kind: options.kind,
    persistent,
    createdAt: new Date(options.now),
    expiresAt: new Date(options.now + lifetime),
  });
  setSessionCookie(reply, token, persistent, options.secure);
  await db
    .update(users)
    .set({
      lastLoginAt: new Date(options.now),
      lastSeenAt: new Date(options.now),
      inactivityWarning: null,
      ...(options.locale ? { locale: options.locale } : {}),
    })
    .where(eq(users.id, options.userId));
}

function setSessionCookie(
  reply: FastifyReply,
  token: string,
  persistent: boolean,
  secure: boolean,
): void {
  reply.setCookie(sessionCookieName(secure), token, {
    httpOnly: true,
    secure,
    sameSite: 'lax',
    path: '/',
    // Without a max age the cookie ends with the browser.
    ...(persistent ? { maxAge: SESSION_LIFETIME_MS.persistent / 1000 } : {}),
  });
}

/** Ends the request's session and clears its cookie. */
export async function endSession(
  db: AppDatabase,
  request: FastifyRequest,
  reply: FastifyReply,
  secure = true,
): Promise<void> {
  if (request.user) {
    await db.delete(sessions).where(eq(sessions.tokenHash, request.user.sessionHash));
  }
  reply.clearCookie(sessionCookieName(secure), {
    path: '/',
    secure,
    httpOnly: true,
    sameSite: 'lax',
  });
}

/** Ends all sessions of a user, except the one with `keepHash`. */
export async function endAllSessions(
  db: AppDatabase,
  userId: string,
  keepHash?: string,
): Promise<void> {
  await db
    .delete(sessions)
    .where(
      and(eq(sessions.userId, userId), keepHash ? ne(sessions.tokenHash, keepHash) : undefined),
    );
}

const PURGE_BATCH_SIZE = 1000;

/** How many expired rows a purge deleted. */
export interface PurgeResult {
  sessions: number;
  tokens: number;
  unverifiedEmails: number;
}

/** Deletes expired sessions, expired account tokens, and their unverified user email addresses. */
export async function purgeExpiredLogins(
  db: AppDatabase,
  now: Date = new Date(),
): Promise<PurgeResult> {
  const result: PurgeResult = { sessions: 0, tokens: 0, unverifiedEmails: 0 };
  // Each batch commits on its own, so logins aren't held up by one long delete.
  for (;;) {
    const expired = db
      .select({ tokenHash: sessions.tokenHash })
      .from(sessions)
      .where(lte(sessions.expiresAt, now))
      .limit(PURGE_BATCH_SIZE);
    const deleted = await db
      .delete(sessions)
      .where(inArray(sessions.tokenHash, expired))
      .returning({ tokenHash: sessions.tokenHash });
    result.sessions += deleted.length;
    if (deleted.length < PURGE_BATCH_SIZE) break;
  }
  for (;;) {
    const expired = db
      .select({ id: accountTokens.id })
      .from(accountTokens)
      .where(lte(accountTokens.expiresAt, now))
      .limit(PURGE_BATCH_SIZE);
    const deleted = await db
      .delete(accountTokens)
      .where(inArray(accountTokens.id, expired))
      .returning({
        id: accountTokens.id,
        userId: accountTokens.userId,
        purpose: accountTokens.purpose,
        email: accountTokens.email,
      });
    result.tokens += deleted.length;
    // Clear unconfirmed addresses once their 48 h verification token expires (never verified ones).
    for (const row of deleted) {
      if (row.purpose !== 'verify_email' || !row.email) continue;
      const cleared = await db
        .update(users)
        .set({ email: null })
        .where(
          and(eq(users.id, row.userId), eq(users.email, row.email), isNull(users.emailVerifiedAt)),
        )
        .returning({ id: users.id });
      result.unverifiedEmails += cleared.length;
    }
    if (deleted.length < PURGE_BATCH_SIZE) return result;
  }
}

const SAFE_METHODS: ReadonlySet<string> = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Registers the cookie parser, the `Origin` check, and the hook that sets `request.user`. */
export async function registerSessions(
  app: FastifyInstance,
  db: AppDatabase,
  options: SessionOptions,
): Promise<void> {
  const clock = options.clock ?? Date.now;
  await app.register(cookie);
  app.decorateRequest('user', null);

  app.addHook('onRequest', async (request, reply) => {
    // Reject cross-site mutating requests via `Sec-Fetch-Site`, `Origin`, or `Referer` (CSRF).
    if (!SAFE_METHODS.has(request.method)) {
      const fetchSite = request.headers['sec-fetch-site'];
      if (fetchSite === 'cross-site' || fetchSite === 'same-site') {
        return reply.status(403).send({ rc: 'error', code: 'forbidden' });
      }
      const source = request.headers.origin ?? request.headers.referer;
      const isApiRoute =
        request.url === '/api' ||
        request.url.startsWith('/api/') ||
        request.url.startsWith('/api?');
      if (
        (isApiRoute && !source && fetchSite !== 'same-origin') ||
        (source && !sameOrigin(source, request.host, options.secureCookies))
      ) {
        return reply.status(403).send({ rc: 'error', code: 'forbidden' });
      }
    }

    const cookieName = sessionCookieName(options.secureCookies);
    const token = request.cookies[cookieName];
    if (!token) return;
    const tokenHash = hashToken(token);
    const now = clock();
    const [row] = await db
      .select({ session: sessions, user: users, group: userGroups })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .leftJoin(userGroups, eq(userGroups.id, users.userGroupId))
      .where(eq(sessions.tokenHash, tokenHash));
    if (!row || row.session.expiresAt.getTime() <= now) {
      if (row) await db.delete(sessions).where(eq(sessions.tokenHash, tokenHash));
      reply.clearCookie(cookieName, {
        path: '/',
        secure: options.secureCookies,
        httpOnly: true,
        sameSite: 'lax',
      });
      return;
    }

    // "Remember me" sessions slide, renewed at most once a day.
    const { session, user, group } = row;
    if (
      session.persistent &&
      session.expiresAt.getTime() < now + SESSION_LIFETIME_MS.persistent - DAY_MS
    ) {
      await db
        .update(sessions)
        .set({ expiresAt: new Date(now + SESSION_LIFETIME_MS.persistent) })
        .where(eq(sessions.tokenHash, tokenHash));
      setSessionCookie(reply, token, true, options.secureCookies);
    }
    // The last day of use, for pruning unused accounts; written at most once a day.
    const today = new Date(now - (now % DAY_MS));
    const locale = acceptLanguageLocale(request.headers['accept-language']);
    await db
      .update(users)
      .set({
        lastSeenAt: new Date(now),
        inactivityWarning: null,
        ...(locale ? { locale } : {}),
      })
      .where(and(eq(users.id, user.id), or(isNull(users.lastSeenAt), lt(users.lastSeenAt, today))));

    request.user = {
      id: user.id,
      account: user.account,
      kind: session.kind,
      email: user.email,
      emailVerified: user.emailVerifiedAt !== null,
      ageConfirmed16: user.ageConfirmed16,
      group: group ? { id: group.id, name: group.name, classCode: group.classCode } : null,
      sessionHash: tokenHash,
    };
  });
}

export function acceptLanguageLocale(header: string | undefined): LocaleCode | undefined {
  if (!header) return undefined;
  for (const part of header.split(',')) {
    const locale = findSupportedLocale(part.split(';')[0] ?? '');
    if (locale) return locale;
  }
  return undefined;
}

function isLoopbackHost(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
}

function sameOrigin(source: string, host: string, requireHttps: boolean): boolean {
  try {
    const parsed = new URL(source);
    const expectedHost = new URL(`${parsed.protocol}//${host}`).host;
    if (parsed.host !== expectedHost) return false;
    if (requireHttps && parsed.protocol !== 'https:' && !isLoopbackHost(parsed.hostname)) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

/** Sends an error reply with a code from the protocol. */
export function sendError(
  reply: FastifyReply,
  status: number,
  code: AccountErrorCode,
  retryAfter?: number,
): FastifyReply {
  if (retryAfter !== undefined) reply.header('Retry-After', String(retryAfter));
  return reply
    .status(status)
    .send({ rc: 'error', code, ...(retryAfter !== undefined ? { retryAfter } : {}) });
}

/** The request's user, or undefined after replying 401. */
export function requireUser(request: FastifyRequest, reply: FastifyReply): AuthUser | undefined {
  if (request.user) return request.user;
  sendError(reply, 401, 'not_logged_in');
  return undefined;
}

/** The request's user if they may own groups and offer templates, or undefined after replying. */
export function requireGroupOwner(
  request: FastifyRequest,
  reply: FastifyReply,
): AuthUser | undefined {
  const user = requireUser(request, reply);
  if (!user) return undefined;
  if (canOwnGroups(user)) return user;
  // A user of 16 or older only lacks the confirmation; anyone else may never own groups.
  const code = user.kind === 'account' && user.ageConfirmed16 ? 'email_not_verified' : 'forbidden';
  sendError(reply, 403, code);
  return undefined;
}
