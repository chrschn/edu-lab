import type { BlocklyWorkspaceState } from '@edulab/core-ast';
import type {
  AddVersionResponse,
  ClassLookupResponse,
  GroupCardsResponse,
  GroupDetailResponse,
  MemberCardsResponse,
  ProgramDraft,
  ProgramListResponse,
  ProgramResponse,
  SessionResponse,
  SharedProgram,
  VersionContentResponse,
  VersionListResponse,
} from '@edulab/protocol';
import { eq } from 'drizzle-orm';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { DatabaseConnection } from '../db/client.js';
import { createDatabaseClient } from '../db/client.js';
import { accountTokens, contents, sessions, users } from '../db/schema.js';
import { buildFastifyApp } from '../app.js';
import { MemoryMailer } from '../mail/mailer.js';
import {
  addUtcMonths,
  INACTIVITY_TTL_MONTHS,
  sweepInactiveAccounts,
} from '../auth/inactivity_sweep.js';
import { purgeExpiredLogins, SESSION_LIFETIME_MS } from '../auth/session.js';
import { Throttle } from '../auth/throttle.js';
import { sweepContents, SWEEP_GRACE_MS } from '../storage/content_sweep.js';
import { sessionCookie } from './test_session.js';

const HOUR_MS = 60 * 60 * 1000;

/** A program with a start block and one wait block; `id` varies the block IDs. */
function draft(waitMs: number, id = 'a', x = 370): ProgramDraft {
  const workspace: BlocklyWorkspaceState = {
    blocks: {
      languageVersion: 0,
      blocks: [
        {
          type: 'robControls_start',
          id: `${id}-start`,
          x,
          y: 70,
          next: {
            block: {
              type: 'robControls_wait_time',
              id: `${id}-wait`,
              inputs: {
                WAIT: {
                  shadow: { type: 'math_number', id: `${id}-n`, fields: { NUM: waitMs } },
                },
              },
            },
          },
        },
      ],
    },
  };
  return { v: 1, robot: 'calliope2017NoBlue', program: { ...workspace } };
}

describe('accounts, programs and groups', () => {
  let conn: DatabaseConnection;
  let app: FastifyInstance;
  let mailer: MemoryMailer;
  let now: number;

  beforeEach(async () => {
    conn = await createDatabaseClient('memory://');
    mailer = new MemoryMailer();
    now = Date.parse('2026-12-01T08:00:00Z');
    app = await buildFastifyApp({ db: conn.db, mailer, clock: () => now });
  });

  afterEach(async () => {
    await conn.close();
  });

  const ORIGIN = 'http://localhost:80';
  const post = (url: string, payload: object, cookie?: string) =>
    app.inject({
      method: 'POST',
      url,
      payload,
      headers: cookie ? { origin: ORIGIN, cookie } : { origin: ORIGIN },
    });
  const get = (url: string, cookie?: string) =>
    app.inject({ method: 'GET', url, headers: cookie ? { cookie } : {} });
  const put = (url: string, payload: object, cookie: string) =>
    app.inject({ method: 'PUT', url, payload, headers: { origin: ORIGIN, cookie } });
  const me = async (cookie: string) =>
    (await get('/api/account/me', cookie)).json<SessionResponse>().user;

  const signUp = async (account: string, email?: string) => {
    const res = await post('/api/account/signup', {
      account,
      password: 'a good password',
      ageConfirmed16: true,
      ...(email ? { email } : {}),
    });
    expect(res.statusCode).toBe(200);
    return sessionCookie(res);
  };

  /** Follows the last mailed link of `kind`. */
  const tokenFromMail = (kind: 'verify' | 'reset') => {
    const text = mailer.sent.at(-1)?.text ?? '';
    const match = new RegExp(`/${kind}\\?token=([\\w-]+)`).exec(text);
    if (!match?.[1]) throw new Error(`No ${kind} link in: ${text}`);
    return match[1];
  };

  /** A teacher with a verified email. */
  const teacher = async () => {
    const cookie = await signUp('teacher', 'teacher@school.example');
    expect((await post('/api/account/verify', { token: tokenFromMail('verify') })).statusCode).toBe(
      200,
    );
    return cookie;
  };

  it('signs up, logs in and out, and refuses requests without a session', async () => {
    const cookie = await signUp('ada');
    expect(await me(cookie)).toMatchObject({ account: 'ada', kind: 'account' });
    expect((await get('/api/programs')).statusCode).toBe(401);
    expect(
      (
        await post('/api/account/signup', {
          account: 'ADA',
          password: 'another one',
          ageConfirmed16: false,
        })
      ).json(),
    ).toMatchObject({ code: 'account_taken' });

    const wrong = await post('/api/account/login', { account: 'ada', password: 'nope' });
    expect(wrong.json()).toMatchObject({ code: 'invalid_credentials' });
    await post('/api/account/logout', {}, cookie);
    expect(await me(cookie)).toBeNull();
  });

  it('keeps "Remember me" sessions 30 days and others 12 hours', async () => {
    await signUp('ada');
    const login = (remember: boolean) =>
      post('/api/account/login', { account: 'ada', password: 'a good password', remember });
    const remembered = await login(true);
    const browser = await login(false);
    const maxAge = (res: LightMyRequestResponse) =>
      res.cookies.find((c) => c.name === '__Host-edu_session' || c.name === 'edu_session')?.maxAge;
    expect(maxAge(remembered)).toBe(SESSION_LIFETIME_MS.persistent / 1000);
    expect(maxAge(browser)).toBeUndefined();

    now += 13 * HOUR_MS;
    expect(await me(sessionCookie(remembered))).not.toBeNull();
    expect(await me(sessionCookie(browser))).toBeNull();
  });

  it('purges expired sessions and account tokens, and keeps the others', async () => {
    // Signing up starts a 30-day session and mails a 48-hour verify link; the login lasts 12 hours.
    const remembered = await signUp('ada', 'ada@example.org');
    await post('/api/account/login', {
      account: 'ada',
      password: 'a good password',
      remember: false,
    });
    const count = async () => ({
      sessions: (await conn.db.select().from(sessions)).length,
      tokens: (await conn.db.select().from(accountTokens)).length,
    });
    expect(await count()).toEqual({ sessions: 2, tokens: 1 });

    expect(await purgeExpiredLogins(conn.db, new Date(now))).toEqual({
      sessions: 0,
      tokens: 0,
      unverifiedEmails: 0,
    });
    const purged = await purgeExpiredLogins(conn.db, new Date(now + 13 * HOUR_MS));
    expect(purged).toEqual({ sessions: 1, tokens: 0, unverifiedEmails: 0 });
    expect(await count()).toEqual({ sessions: 1, tokens: 1 });
    expect(await me(remembered)).not.toBeNull();
    expect((await me(remembered))?.email).toBe('ada@example.org');

    const afterVerify = await purgeExpiredLogins(
      conn.db,
      new Date(now + SESSION_LIFETIME_MS.persistent + HOUR_MS),
    );
    expect(afterVerify).toEqual({ sessions: 1, tokens: 1, unverifiedEmails: 1 });
    expect(await count()).toEqual({ sessions: 0, tokens: 0 });
    const [ada] = await conn.db.select().from(users).where(eq(users.account, 'ada'));
    expect(ada?.email).toBeNull();
  });

  it('keeps verified emails intact when an expired verify token is purged', async () => {
    const cookie = await teacher();
    const [row] = await conn.db.select().from(users).where(eq(users.account, 'teacher'));
    if (!row) throw new Error('Expected teacher account');
    await conn.db.insert(accountTokens).values({
      userId: row.id,
      purpose: 'verify_email',
      tokenHash: 'stale-hash',
      email: 'teacher@school.example',
      expiresAt: new Date(now - HOUR_MS),
    });
    const purged = await purgeExpiredLogins(conn.db, new Date(now));
    expect(purged).toEqual({ sessions: 0, tokens: 1, unverifiedEmails: 0 });
    expect((await me(cookie))?.email).toBe('teacher@school.example');
  });

  it('warns verified accounts at 30 d and 7 d and deletes after 36 months of inactivity', async () => {
    await teacher();
    const childSignup = await post('/api/account/signup', {
      account: 'kid',
      password: 'a good password',
      ageConfirmed16: false,
      email: 'parent@home.example',
    });
    expect(childSignup.statusCode).toBe(200);
    expect((await post('/api/account/verify', { token: tokenFromMail('verify') })).statusCode).toBe(
      200,
    );
    await signUp('anon_user');

    const start = new Date(now);
    const expires = addUtcMonths(start, INACTIVITY_TTL_MONTHS).getTime();
    const DAY_MS = 24 * HOUR_MS;
    await conn.db.update(users).set({ lastSeenAt: start, lastLoginAt: start, createdAt: start });

    // Before the 30-day window: nothing sent or deleted.
    mailer.sent.length = 0;
    expect(await sweepInactiveAccounts(conn.db, mailer, new Date(expires - 31 * DAY_MS))).toEqual({
      warned30d: 0,
      warned7d: 0,
      deleted: 0,
      emailsSent: 0,
      mailFailures: 0,
    });

    // At 30 days left: warns teacher (default 'de') and parents (stored 'en' after login).
    await app.inject({
      method: 'POST',
      url: '/api/account/login',
      payload: { account: 'teacher', password: 'a good password', remember: true },
      headers: { origin: ORIGIN, 'accept-language': 'en-US,en;q=0.9' },
    });
    await conn.db.update(users).set({ lastSeenAt: start, lastLoginAt: start, createdAt: start });
    mailer.sent.length = 0;
    expect(await sweepInactiveAccounts(conn.db, mailer, new Date(expires - 30 * DAY_MS))).toEqual({
      warned30d: 2,
      warned7d: 0,
      deleted: 0,
      emailsSent: 2,
      mailFailures: 0,
    });
    expect(mailer.sent.map((m) => m.to).sort()).toEqual([
      'parent@home.example',
      'teacher@school.example',
    ]);
    expect(mailer.sent.find((m) => m.to === 'teacher@school.example')?.subject).toContain(
      'will be deleted in 30 days',
    );
    expect(mailer.sent.find((m) => m.to === 'parent@home.example')?.subject).toContain('Kindes');

    // Re-running in the 30-day window does not duplicate emails.
    expect(await sweepInactiveAccounts(conn.db, mailer, new Date(expires - 20 * DAY_MS))).toEqual({
      warned30d: 0,
      warned7d: 0,
      deleted: 0,
      emailsSent: 0,
      mailFailures: 0,
    });

    // Teacher logs in: resets inactivity warning and refreshes lastSeenAt.
    now = expires - 10 * DAY_MS;
    expect(
      (
        await post('/api/account/login', {
          account: 'teacher',
          password: 'a good password',
          remember: true,
        })
      ).statusCode,
    ).toBe(200);
    const [teacherAfter] = await conn.db.select().from(users).where(eq(users.account, 'teacher'));
    expect(teacherAfter?.inactivityWarning).toBeNull();

    // At 7 days left: only kid's parents receive the final reminder.
    mailer.sent.length = 0;
    expect(await sweepInactiveAccounts(conn.db, mailer, new Date(expires - 7 * DAY_MS))).toEqual({
      warned30d: 0,
      warned7d: 1,
      deleted: 0,
      emailsSent: 1,
      mailFailures: 0,
    });
    expect(mailer.sent.map((m) => m.to)).toEqual(['parent@home.example']);

    // Past 36 months: kid and anon_user are deleted; only kid's parents get a confirmation email.
    mailer.sent.length = 0;
    expect(await sweepInactiveAccounts(conn.db, mailer, new Date(expires + DAY_MS))).toEqual({
      warned30d: 0,
      warned7d: 0,
      deleted: 2,
      emailsSent: 1,
      mailFailures: 0,
    });
    expect(mailer.sent.map((m) => m.to)).toEqual(['parent@home.example']);
    expect(mailer.sent[0]?.subject).toContain('wurde gelöscht');
    const remaining = (await conn.db.select().from(users)).map((u) => u.account);
    expect(remaining).toEqual(['teacher']);
  });

  it('refuses mutating requests from a foreign, cross-scheme, or cross-site origin', async () => {
    const foreign = await app.inject({
      method: 'POST',
      url: '/api/account/login',
      headers: { origin: 'https://evil.example', host: 'lab.example' },
      payload: { account: 'x', password: 'y' },
    });
    expect(foreign.statusCode).toBe(403);

    const crossScheme = await app.inject({
      method: 'POST',
      url: '/api/account/login',
      headers: { origin: 'http://lab.example', host: 'lab.example' },
      payload: { account: 'x', password: 'y' },
    });
    expect(crossScheme.statusCode).toBe(403);

    const crossSite = await app.inject({
      method: 'POST',
      url: '/api/account/login',
      headers: { 'sec-fetch-site': 'cross-site', host: 'lab.example' },
      payload: { account: 'x', password: 'y' },
    });
    expect(crossSite.statusCode).toBe(403);

    const sameSiteSubdomain = await app.inject({
      method: 'POST',
      url: '/api/account/login',
      headers: { 'sec-fetch-site': 'same-site', host: 'lab.example' },
      payload: { account: 'x', password: 'y' },
    });
    expect(sameSiteSubdomain.statusCode).toBe(403);

    const sameOriginFetchMetadata = await app.inject({
      method: 'POST',
      url: '/api/account/login',
      headers: { 'sec-fetch-site': 'same-origin', host: 'lab.example' },
      payload: { account: 'x', password: 'y' },
    });
    expect(sameOriginFetchMetadata.statusCode).toBe(401);

    const foreignReferer = await app.inject({
      method: 'POST',
      url: '/api/account/login',
      headers: { referer: 'https://evil.example/page', host: 'lab.example' },
      payload: { account: 'x', password: 'y' },
    });
    expect(foreignReferer.statusCode).toBe(403);

    const missingOriginAndReferer = await app.inject({
      method: 'POST',
      url: '/api/account/login',
      headers: { host: 'lab.example' },
      payload: { account: 'x', password: 'y' },
    });
    expect(missingOriginAndReferer.statusCode).toBe(403);

    const localhostDev = await app.inject({
      method: 'POST',
      url: '/api/account/login',
      headers: { origin: 'http://localhost:1999', host: 'localhost:1999' },
      payload: { account: 'x', password: 'y' },
    });
    expect(localhostDev.statusCode).toBe(401);
  });

  it('locks an account out after failed logins, with Retry-After', async () => {
    const oversized = await post('/api/account/login', {
      account: 'a'.repeat(101),
      password: 'x',
    });
    expect(oversized.statusCode).toBe(400);

    await signUp('ada');
    for (let i = 0; i < 5; i++) {
      await post('/api/account/login', { account: 'ada', password: 'wrong' });
    }
    const locked = await post('/api/account/login', {
      account: 'ada',
      password: 'a good password',
    });
    expect(locked.statusCode).toBe(429);
    expect(Number(locked.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('verifies an email and resets the password with the mailed code, once', async () => {
    const cookie = await signUp('ada', 'ada@example.org');
    expect(await me(cookie)).toMatchObject({ emailVerified: false });
    // An unverified address gets no reset code, but its confirmation link again.
    const before = mailer.sent.length;
    await post('/api/account/forgot', { account: 'ada' });
    expect(mailer.sent.length).toBe(before + 1);
    expect(mailer.sent.at(-1)?.text).toMatch(/\/verify\?token=/);

    expect((await post('/api/account/verify', { token: tokenFromMail('verify') })).statusCode).toBe(
      200,
    );
    expect(await me(cookie)).toMatchObject({ emailVerified: true });

    await post('/api/account/forgot', { account: 'ada' });
    const code = /\b(\d{6})\b/.exec(mailer.sent.at(-1)?.text ?? '')?.[1] ?? '';
    const wrongCode = code === '000000' ? '111111' : '000000';
    expect(
      (
        await post('/api/account/reset', {
          account: 'ada',
          code: wrongCode,
          password: 'new password',
        })
      ).statusCode,
    ).toBe(400);
    const reset = await post('/api/account/reset', {
      account: 'ada',
      code,
      password: 'new password',
    });
    expect(reset.statusCode).toBe(200);
    // The code logs in the tab it was typed in; other sessions end.
    expect(await me(sessionCookie(reset))).toMatchObject({ account: 'ada' });
    expect(await me(cookie)).toBeNull();
    expect(
      (await post('/api/account/reset', { account: 'ada', code, password: 'third password' }))
        .statusCode,
    ).toBe(400);
    expect(
      (await post('/api/account/login', { account: 'ada', password: 'new password' })).statusCode,
    ).toBe(200);
  });

  it('writes to the parents of a user under 16, who get no groups until they confirm their age', async () => {
    const signup = await post('/api/account/signup', {
      account: 'kid',
      password: 'a good password',
      ageConfirmed16: false,
      email: 'parents@example.org',
    });
    expect(signup.statusCode).toBe(200);
    const cookie = sessionCookie(signup);
    expect(mailer.sent.at(-1)).toMatchObject({ to: 'parents@example.org' });
    expect(mailer.sent.at(-1)?.text).toContain('someone created the EDU Lab account "kid"');
    expect(mailer.sent.at(-1)?.text).toContain('/privacy');
    await post('/api/account/verify', { token: tokenFromMail('verify') });
    expect(await me(cookie)).toMatchObject({ emailVerified: true, ageConfirmed16: false });

    // Resets go to the parents; groups and templates need an address of the user's own.
    await post('/api/account/forgot', { account: 'kid' });
    expect(mailer.sent.at(-1)?.subject).toMatch(/^Password reset code for the EDU Lab account kid/);
    const denied = await post('/api/groups', { name: '5b', members: ['Mia'] }, cookie);
    expect(denied.json()).toMatchObject({ code: 'forbidden' });

    // Confirming age 16+ requires currentPassword and re-verification even with the same address.
    const wrongPw = {
      email: 'parents@example.org',
      currentPassword: 'wrong password',
      ageConfirmed16: true,
    };
    expect((await post('/api/account/email', wrongPw, cookie)).statusCode).toBe(401);

    const before = mailer.sent.length;
    const confirm = {
      email: 'parents@example.org',
      currentPassword: 'a good password',
      ageConfirmed16: true,
    };
    expect((await post('/api/account/email', confirm, cookie)).statusCode).toBe(200);
    expect(mailer.sent.length).toBe(before + 1);
    expect(await me(cookie)).toMatchObject({ emailVerified: false, ageConfirmed16: true });
    expect(
      (await post('/api/groups', { name: '5b', members: ['Mia'] }, cookie)).json(),
    ).toMatchObject({ code: 'email_not_verified' });
    await post('/api/account/verify', { token: tokenFromMail('verify') });
    expect(await me(cookie)).toMatchObject({ emailVerified: true, ageConfirmed16: true });
    expect((await post('/api/groups', { name: '5b', members: ['Mia'] }, cookie)).statusCode).toBe(
      200,
    );

    // A new address is the user's own, and unverified until its link is followed.
    const other = sessionCookie(
      await post('/api/account/signup', {
        account: 'kid2',
        password: 'a good password',
        ageConfirmed16: false,
      }),
    );
    const own = {
      email: 'kid2@example.org',
      currentPassword: 'a good password',
      ageConfirmed16: true,
    };
    expect((await post('/api/account/email', own, other)).statusCode).toBe(200);
    expect(mailer.sent.at(-1)).toMatchObject({ to: 'kid2@example.org' });
    expect(mailer.sent.at(-1)?.text).toMatch(/^Hello kid2,/);
    expect(await me(other)).toMatchObject({ emailVerified: false, ageConfirmed16: true });
    const unverified = await post('/api/groups', { name: '6a', members: ['Ben'] }, other);
    expect(unverified.json()).toMatchObject({ code: 'email_not_verified' });
  });

  it('expires the reset link after an hour', async () => {
    await signUp('ada', 'ada@example.org');
    await post('/api/account/verify', { token: tokenFromMail('verify') });
    await post('/api/account/forgot', { account: 'ada' });
    const token = tokenFromMail('reset');
    now += 2 * HOUR_MS;
    expect((await post('/api/account/reset', { token, password: 'new password' })).statusCode).toBe(
      400,
    );
  });

  it('saves drafts with revisions and adds a version only when a run changed the program', async () => {
    const cookie = await signUp('ada');
    const created = await post('/api/programs', { name: 'Square', draft: draft(500) }, cookie);
    const { program } = created.json<ProgramResponse>();
    expect(program.revision).toBe(0);
    expect(
      (await post('/api/programs', { name: 'Square', draft: draft(500) }, cookie)).json(),
    ).toMatchObject({ code: 'name_taken' });
    expect(
      (await post('/api/programs', { name: '2fast', draft: draft(500) }, cookie)).statusCode,
    ).toBe(400);

    const save = (revision: number, saved: SharedProgram) =>
      put(`/api/programs/${program.id}/draft`, { revision, draft: saved }, cookie);
    expect((await save(0, draft(600))).json()).toMatchObject({ revision: 1 });
    // A tab that saves an old revision gets a conflict.
    expect((await save(0, draft(700))).statusCode).toBe(409);

    const run = async (ms: number, id: string, x: number) =>
      (
        await post(
          `/api/programs/${program.id}/versions`,
          { trigger: 'run_sim', program: draft(ms, id, x) },
          cookie,
        )
      ).json<AddVersionResponse>().version;
    expect(await run(500, 'a', 370)).not.toBeNull();
    // Moved blocks with new IDs are the same program.
    expect(await run(500, 'b', 10)).toBeNull();
    expect(await run(800, 'b', 10)).toMatchObject({ trigger: 'run_sim', blockCount: 3 });
    // Where the robot is isn't stored: a moved robot is the same program, the scene is kept.
    const obstacles = [{ x: 100, y: 50, width: 20, height: 30 }];
    for (const thetaRad of [0, 6.283]) {
      const moved: SharedProgram = {
        ...draft(800, 'b', 10),
        sim: { background: 'simple', robotPose: { x: 46.7, y: 46.7, thetaRad }, obstacles },
      };
      const response = await post(
        `/api/programs/${program.id}/versions`,
        { trigger: 'run_sim', program: moved },
        cookie,
      );
      expect(response.json<AddVersionResponse>().version).toBeNull();
      expect((await save(1 + (thetaRad > 0 ? 1 : 0), moved)).statusCode).toBe(200);
    }
    const stored = (await get(`/api/programs/${program.id}`, cookie)).json<ProgramResponse>();
    expect(stored.draft.sim).toEqual({ background: 'simple', obstacles });

    const versions = (
      await get(`/api/programs/${program.id}/versions`, cookie)
    ).json<VersionListResponse>().versions;
    expect(versions).toHaveLength(2);
    const opened = (
      await get(`/api/programs/${program.id}/versions/${versions[1]?.id}`, cookie)
    ).json<VersionContentResponse>();
    expect(JSON.stringify(opened.program)).toContain('"NUM":500');
    expect(JSON.stringify(opened.program)).toContain('"x":370');
  });

  it('stores equal programs of different users once, and sweeps unreferenced contents', async () => {
    const ada = await signUp('ada');
    const bob = await signUp('bob');
    for (const [cookie, id] of [
      [ada, 'a'],
      [bob, 'b'],
    ] as const) {
      const { program } = (
        await post('/api/programs', { name: 'Square', draft: draft(500, id) }, cookie)
      ).json<ProgramResponse>();
      await post(
        `/api/programs/${program.id}/versions`,
        { trigger: 'run_sim', program: draft(500, id, id === 'a' ? 0 : 900) },
        cookie,
      );
    }
    expect(await conn.db.select().from(contents)).toHaveLength(1);

    // Deleting the accounts leaves the content; the sweep removes it after the grace time.
    for (const cookie of [ada, bob]) {
      await app.inject({
        method: 'DELETE',
        url: '/api/account',
        headers: { origin: ORIGIN, cookie },
        payload: { password: 'a good password' },
      });
    }
    // Contents get the database's time, not the test clock.
    expect((await sweepContents(conn.db, new Date())).rows).toBe(0);
    const swept = await sweepContents(conn.db, new Date(Date.now() + SWEEP_GRACE_MS + 1000));
    expect(swept).toMatchObject({ rows: 1, ran: true });
    expect(await conn.db.select().from(contents)).toHaveLength(0);
  });

  it('keeps contents that a configuration still refers to', async () => {
    const cookie = await signUp('ada');
    const { configuration } = (
      await put(
        '/api/configurations',
        {
          name: 'Mine',
          robot: 'calliope2017NoBlue',
          configuration: { robot: 'calliope2017NoBlue', components: {} },
        },
        cookie,
      )
    ).json<{ configuration: { id: string } }>();
    expect(configuration.id).toBeDefined();
    const swept = await sweepContents(conn.db, new Date(Date.now() + 2 * SWEEP_GRACE_MS));
    expect(swept.rows).toBe(0);
  });

  it('renames only own configurations, to a name still free for the robot', async () => {
    const ada = await signUp('ada');
    const save = async (name: string, robot: string) =>
      (
        await put(
          '/api/configurations',
          { name, robot, configuration: { robot, components: {} } },
          ada,
        )
      ).json<{ configuration: { id: string } }>().configuration.id;
    const id = await save('Mine', 'calliope2017NoBlue');
    await save('Taken', 'calliope2017NoBlue');
    await save('Other', 'ev3dev');
    const rename = (name: string, cookie: string) =>
      app.inject({
        method: 'PATCH',
        url: `/api/configurations/${id}`,
        payload: { name },
        headers: { origin: ORIGIN, cookie },
      });

    expect((await rename('Taken', ada)).json()).toMatchObject({ code: 'name_taken' });
    expect((await rename('Other', ada)).json()).toMatchObject({
      configuration: { id, name: 'Other', robot: 'calliope2017NoBlue' },
    });
    expect((await rename('Bob’s', await signUp('bob'))).statusCode).toBe(404);
  });

  it('lets a verified teacher create a group whose members log in with pictures', async () => {
    const unverified = await signUp('nobody');
    expect(
      (await post('/api/groups', { name: '5b', members: ['Mia'] }, unverified)).statusCode,
    ).toBe(403);

    const cookie = await teacher();
    const created = await post('/api/groups', { name: '5b', members: ['Mia', 'Ben'] }, cookie);
    const { group, cards } = created.json<MemberCardsResponse>();
    expect(group.classCode).toMatch(/^[B-DF-HJ-NP-TV-Z]{3}\d{3}$/);
    expect(cards.map((c) => c.nickname)).toEqual(['Mia', 'Ben']);

    const typed = `${group.classCode.slice(0, 3).toLowerCase()} ${group.classCode.slice(3)}`;
    const lookup = (
      await get(`/api/class/${encodeURIComponent(typed)}`)
    ).json<ClassLookupResponse>();
    expect(lookup.members).toEqual(['Ben', 'Mia']);

    const mia = cards[0];
    const wrong = await post('/api/class/login', {
      classCode: group.classCode,
      nickname: 'Mia',
      pictures: mia.pictures.map((p) => (p === 'fox' ? 'elephant' : 'fox')),
    });
    expect(wrong.statusCode).toBe(401);
    const login = await post('/api/class/login', {
      classCode: typed,
      nickname: 'mia',
      pictures: mia.pictures,
    });
    expect(login.statusCode).toBe(200);
    const student = sessionCookie(login);
    expect(await me(student)).toMatchObject({ kind: 'group', group: { name: '5b' } });
    // Members can't create groups or change an email.
    expect((await post('/api/groups', { name: 'x', members: ['y'] }, student)).statusCode).toBe(
      403,
    );

    // Group sessions end after two hours.
    now += SESSION_LIFETIME_MS.group + 1;
    expect(await me(student)).toBeNull();

    // A new card ends the member's sessions and changes the pictures.
    const relogin = sessionCookie(
      await post('/api/class/login', {
        classCode: group.classCode,
        nickname: 'Mia',
        pictures: mia.pictures,
      }),
    );
    const reset = (
      await post(`/api/groups/${group.id}/members/${mia.memberId}/reset`, {}, cookie)
    ).json<MemberCardsResponse>();
    expect(reset.cards).toHaveLength(1);
    expect(await me(relogin)).toBeNull();

    // Cards print again with the stored pictures, for the group or one member.
    const all = (await get(`/api/groups/${group.id}/cards`, cookie)).json<GroupCardsResponse>();
    expect(all.cards.map((c) => [c.nickname, c.pictures])).toEqual([
      ['Ben', cards[1].pictures],
      ['Mia', reset.cards[0].pictures],
    ]);
    expect(all.missing).toEqual([]);
    const one = (
      await get(`/api/groups/${group.id}/cards?member=${mia.memberId}`, cookie)
    ).json<GroupCardsResponse>();
    expect(one.cards.map((c) => c.nickname)).toEqual(['Mia']);
    expect((await get(`/api/groups/${group.id}/cards`, unverified)).statusCode).toBe(403);
  });

  it('offers templates that members copy into their own programs', async () => {
    const cookie = await teacher();
    const { group, cards } = (
      await post('/api/groups', { name: '5b', members: ['Mia'] }, cookie)
    ).json<MemberCardsResponse>();
    const { program } = (
      await post('/api/programs', { name: 'Square task', draft: draft(500) }, cookie)
    ).json<ProgramResponse>();
    await post(
      `/api/programs/${program.id}/versions`,
      { trigger: 'save', program: draft(500) },
      cookie,
    );
    expect(
      (await put(`/api/groups/${group.id}/programs/${program.id}`, {}, cookie)).statusCode,
    ).toBe(200);

    const student = sessionCookie(
      await post('/api/class/login', {
        classCode: group.classCode,
        nickname: 'Mia',
        pictures: cards[0].pictures,
      }),
    );
    const list = (await get('/api/programs', student)).json<ProgramListResponse>();
    expect(list.programs).toEqual([]);
    expect(list.templates).toMatchObject([{ name: 'Square task', group: { name: '5b' } }]);

    // Students can copy a shared template, but cannot read its version history (MED-10).
    expect((await get(`/api/programs/${program.id}/versions`, student)).statusCode).toBe(404);
    expect((await get(`/api/programs/${program.id}/versions`, cookie)).statusCode).toBe(200);

    const copy = (
      await post(`/api/programs/${program.id}/copy`, {}, student)
    ).json<ProgramResponse>();
    expect(copy.program).toMatchObject({ name: 'Square task', versionCount: 1 });
    const second = await post(`/api/programs/${program.id}/copy`, {}, student);
    expect(second.json<ProgramResponse>().program.name).toBe('Square task (2)');
    expect(
      (await post(`/api/programs/${program.id}/copy`, { name: 'a/b' }, student)).statusCode,
    ).toBe(400);
    // The copy's first version shares the template's content.
    expect(await conn.db.select().from(contents)).toHaveLength(1);

    // The teacher reads the member's programs; others can't.
    const members = await get(
      `/api/groups/${group.id}/members/${cards[0].memberId}/programs`,
      cookie,
    );
    expect(members.json<ProgramListResponse>().programs).toHaveLength(2);
    const stranger = await signUp('stranger');
    expect((await get(`/api/programs/${copy.program.id}`, stranger)).statusCode).toBe(404);
    expect((await get(`/api/programs/${copy.program.id}`, cookie)).statusCode).toBe(200);

    // The group lists what is shared with it, and only that; unsharing keeps members' copies.
    const { configuration } = (
      await put(
        '/api/configurations',
        {
          name: 'Two motors',
          robot: 'calliope2017NoBlue',
          configuration: { robot: 'calliope2017NoBlue', components: {} },
        },
        cookie,
      )
    ).json<{ configuration: { id: string } }>();
    await put(`/api/groups/${group.id}/configurations/${configuration.id}`, {}, cookie);
    const other = (
      await post('/api/groups', { name: '6a', members: ['Ben'] }, cookie)
    ).json<MemberCardsResponse>().group;
    const detail = async (id: string) =>
      (await get(`/api/groups/${id}`, cookie)).json<GroupDetailResponse>().group;
    expect(await detail(group.id)).toMatchObject({
      programs: [{ id: program.id, name: 'Square task' }],
      configurations: [{ id: configuration.id, name: 'Two motors' }],
    });
    expect(await detail(other.id)).toMatchObject({ programs: [], configurations: [] });
    await app.inject({
      method: 'DELETE',
      url: `/api/groups/${group.id}/programs/${program.id}`,
      headers: { origin: ORIGIN, cookie },
    });
    expect((await detail(group.id)).programs).toEqual([]);
    const after = (await get('/api/programs', student)).json<ProgramListResponse>();
    expect(after.templates).toEqual([]);
    expect(after.programs).toHaveLength(2);

    // Deleting the group deletes its members.
    await app.inject({
      method: 'DELETE',
      url: `/api/groups/${group.id}`,
      headers: { origin: ORIGIN, cookie },
    });
    expect(await conn.db.select().from(users).where(eq(users.account, 'Mia'))).toHaveLength(0);
  });

  it('blocks parallel login bursts and parallel reset-code bursts (HIGH-12)', async () => {
    await teacher();
    // 10 parallel wrong logins must hit the 5/min per-account cap immediately.
    const loginResults = await Promise.all(
      Array.from({ length: 10 }, () =>
        post('/api/account/login', { account: 'teacher', password: 'wrongpassword' }),
      ),
    );
    expect(loginResults.filter((r) => r.statusCode === 401)).toHaveLength(5);
    expect(loginResults.filter((r) => r.statusCode === 429)).toHaveLength(5);

    // Trigger a password reset so we have both the 6-digit code and the 256-bit link token.
    await post('/api/account/forgot', { account: 'teacher' });
    const linkToken = tokenFromMail('reset');
    expect(linkToken).toBeTruthy();

    // 10 parallel wrong code attempts must be capped at 5 by the per-account throttle / atomic SQL.
    const resetResults = await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        post('/api/account/reset', {
          account: 'teacher',
          code: String(i).padStart(6, '0'),
          password: 'newpassword1',
        }),
      ),
    );
    expect(resetResults.filter((r) => r.statusCode === 429).length).toBeGreaterThanOrEqual(5);

    // Even after 5 bad codes, the 256-bit email link token still works.
    const viaLink = await post('/api/account/reset', {
      token: linkToken,
      password: 'newpassword1',
    });
    expect(viaLink.statusCode).toBe(200);
  });

  it('rejects concurrent case-colliding signups and group member additions', async () => {
    const signups = await Promise.all([
      post('/api/account/signup', {
        account: 'AdaLovelace',
        password: 'password123',
        ageConfirmed16: true,
      }),
      post('/api/account/signup', {
        account: 'adalovelace',
        password: 'password456',
        ageConfirmed16: true,
      }),
    ]);
    expect(signups.map((r) => r.statusCode).sort()).toEqual([200, 409]);

    const cookie = await teacher();
    const created = (await post('/api/groups', { name: '5a', members: ['Mia'] }, cookie)).json<{
      group: { id: string };
    }>();
    const added = await Promise.all([
      post(`/api/groups/${created.group.id}/members`, { members: ['Leo'] }, cookie),
      post(`/api/groups/${created.group.id}/members`, { members: ['leo'] }, cookie),
    ]);
    expect(added.map((r) => r.statusCode).sort()).toEqual([200, 409]);
  });

  it('bounds configuration payload size and sliding hourly byte-write budgets', async () => {
    const cookie = await teacher();
    const oversized = await app.inject({
      method: 'PUT',
      url: '/api/configurations',
      headers: { origin: ORIGIN, cookie, 'content-type': 'application/json' },
      payload: JSON.stringify({
        name: 'Huge',
        robot: 'ev3dev',
        configuration: { robot: 'ev3dev', components: {}, pad: 'x'.repeat(70_000) },
      }),
    });
    expect(oversized.statusCode).toBe(413);

    let clock = 1_000_000;
    const throttle = new Throttle(() => clock);
    expect(throttle.checkBytes('write_bytes:u1', 600, 1000)).toBe(0);
    expect(throttle.checkBytes('write_bytes:u1', 500, 1000)).toBeGreaterThan(0);
    clock += HOUR_MS + 1;
    expect(throttle.checkBytes('write_bytes:u1', 500, 1000)).toBe(0);
  });

  it('prevents an outside IP from locking out a teacher or group member on another IP', async () => {
    const cookie = await teacher();
    const created = (await post('/api/groups', { name: '5b', members: ['Mia'] }, cookie)).json<{
      group: { classCode: string };
      cards: Array<{ pictures: string[] }>;
    }>();

    for (let i = 0; i < 5; i++) {
      await app.inject({
        method: 'POST',
        url: '/api/account/login',
        remoteAddress: '203.0.113.9',
        headers: { origin: ORIGIN },
        payload: { account: 'teacher', password: 'wrongpassword' },
      });
    }
    const attackerLocked = await app.inject({
      method: 'POST',
      url: '/api/account/login',
      remoteAddress: '203.0.113.9',
      headers: { origin: ORIGIN },
      payload: { account: 'teacher', password: 'a good password' },
    });
    expect(attackerLocked.statusCode).toBe(429);

    const teacherFromSchool = await app.inject({
      method: 'POST',
      url: '/api/account/login',
      remoteAddress: '198.51.100.10',
      headers: { origin: ORIGIN },
      payload: { account: 'teacher', password: 'a good password' },
    });
    expect(teacherFromSchool.statusCode).toBe(200);

    const wrongPictures =
      created.cards[0]?.pictures[0] === 'fox'
        ? ['owl', 'owl', 'owl', 'owl']
        : ['fox', 'fox', 'fox', 'fox'];
    for (let i = 0; i < 5; i++) {
      await app.inject({
        method: 'POST',
        url: '/api/class/login',
        remoteAddress: '203.0.113.9',
        headers: { origin: ORIGIN },
        payload: {
          classCode: created.group.classCode,
          nickname: 'Mia',
          pictures: wrongPictures,
        },
      });
    }
    const attackerMemberLocked = await app.inject({
      method: 'POST',
      url: '/api/class/login',
      remoteAddress: '203.0.113.9',
      headers: { origin: ORIGIN },
      payload: {
        classCode: created.group.classCode,
        nickname: 'Mia',
        pictures: created.cards[0]?.pictures,
      },
    });
    expect(attackerMemberLocked.statusCode).toBe(429);

    const miaFromSchool = await app.inject({
      method: 'POST',
      url: '/api/class/login',
      remoteAddress: '198.51.100.10',
      headers: { origin: ORIGIN },
      payload: {
        classCode: created.group.classCode,
        nickname: 'Mia',
        pictures: created.cards[0]?.pictures,
      },
    });
    expect(miaFromSchool.statusCode).toBe(200);
  });

  it('creates large groups concurrently without exhausting the global scrypt queue', async () => {
    const cookie = await teacher();
    const members = (prefix: string) => Array.from({ length: 40 }, (_, i) => `${prefix}${i + 1}`);
    const [g1, g2] = await Promise.all([
      post('/api/groups', { name: 'Class 1', members: members('A') }, cookie),
      post('/api/groups', { name: 'Class 2', members: members('B') }, cookie),
    ]);
    expect(g1.statusCode).toBe(200);
    expect(g2.statusCode).toBe(200);
  });

  it('throttles repeated signups to one email and preserves teacher verification on SMTP failure', async () => {
    for (let i = 0; i < 3; i++) {
      const ok = await post('/api/account/signup', {
        account: `user${i}`,
        password: 'a good password',
        email: 'target@example.org',
        ageConfirmed16: true,
      });
      expect(ok.statusCode).toBe(200);
    }
    const bombed = await post('/api/account/signup', {
      account: 'user3',
      password: 'a good password',
      email: 'target@example.org',
      ageConfirmed16: true,
    });
    expect(bombed.statusCode).toBe(429);

    const cookie = await teacher();
    const origSend = mailer.send.bind(mailer);
    mailer.send = () => Promise.reject(new Error('SMTP down'));
    try {
      const failedChange = await post(
        '/api/account/email',
        { email: 'new@school.example', currentPassword: 'a good password' },
        cookie,
      );
      expect(failedChange.statusCode).toBe(500);
    } finally {
      mailer.send = origSend;
    }
    // Teacher keeps their verified address and can still create groups after a transient SMTP error.
    expect(await me(cookie)).toMatchObject({
      email: 'teacher@school.example',
      emailVerified: true,
    });
  });
});
