import { getRequiredPlatformManifest } from '@edulab/platforms';
import { describe, expect, it } from 'vitest';
import {
  buildFastifyApp,
  createDatabaseClient,
  telemetryClientEnv,
  telemetryCompileComponents,
  telemetryCompiles,
  telemetryEntries,
  telemetryEvents,
  telemetryLabLoads,
  telemetryRobotLinks,
} from '../index.js';
import { RobotCommunicator } from '../services/robot_communicator.js';

const FIXED_TIME = Date.UTC(2026, 11, 22, 12, 0, 0);
const ORIGIN = 'http://localhost:80';

describe('Tier-1 API telemetry', () => {
  it('records boot entries, client environment, and lab loads from functional requests', async () => {
    const conn = await createDatabaseClient('memory://');
    const app = await buildFastifyApp({
      db: conn.db,
      clock: () => FIXED_TIME,
      lookupCountry: () => 'DE',
    });

    await app.inject({
      method: 'GET',
      url: '/api/account/me',
      headers: {
        referer: 'https://lab.example.org/',
        'accept-language': 'de-DE,de;q=0.9',
        'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0 Safari/537.36',
      },
    });
    await app.inject({
      method: 'GET',
      url: '/api/init',
      headers: {
        referer: 'https://lab.example.org/?loadSystem=ev3pybricks&tier=expert&lang=de',
        'accept-language': 'en',
        'user-agent': 'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0',
      },
    });

    expect(await conn.db.select().from(telemetryEntries)).toEqual([
      {
        day: '2026-12-22',
        entryKind: 'landing',
        locale: 'de',
        sessionKind: 'anonymous',
        isBot: false,
        loads: 1,
      },
    ]);
    expect(await conn.db.select().from(telemetryClientEnv)).toEqual([
      {
        day: '2026-12-22',
        country: 'DE',
        browser: 'chrome',
        os: 'windows',
        isBot: false,
        loads: 1,
      },
    ]);
    expect(await conn.db.select().from(telemetryLabLoads)).toEqual([
      {
        day: '2026-12-22',
        robot: 'ev3pybricks',
        preset: '',
        tier: 'expert',
        locale: 'de',
        sessionKind: 'anonymous',
        isBot: false,
        loads: 1,
      },
    ]);

    await app.close();
    await conn.close();
  });

  it('records compile outcomes and configured hardware components', async () => {
    const conn = await createDatabaseClient('memory://');
    const ev3 = getRequiredPlatformManifest('ev3dev');
    const app = await buildFastifyApp({
      db: conn.db,
      clock: () => FIXED_TIME,
    });

    await app.inject({
      method: 'POST',
      url: '/api/projectWorkflow',
      headers: { origin: ORIGIN },
      payload: {
        workflow: 'compilenative',
        robot: 'ev3dev',
        programName: 'testprog',
        language: 'en',
        configuration: ev3.presetConfigurations[0]?.configuration ?? {
          robot: 'ev3dev',
          components: {},
        },
        sourceCode: 'print("hi")',
      },
    });

    expect(await conn.db.select().from(telemetryCompiles)).toEqual([
      expect.objectContaining({
        day: '2026-12-22',
        robot: 'ev3dev',
        workflow: 'compilenative',
        outcome: 'ok',
        sessionKind: 'anonymous',
        attempts: 1,
      }),
    ]);
    const components = await conn.db.select().from(telemetryCompileComponents);
    expect(components.length).toBeGreaterThan(0);

    await app.close();
    await conn.close();
  });

  it('records robot token-daemon pairing, download, and exit-status events', async () => {
    const conn = await createDatabaseClient('memory://');
    const communicator = new RobotCommunicator({
      approvalTimeoutMs: 500,
      pushHoldMs: 50,
    });
    const ev3 = getRequiredPlatformManifest('ev3dev');
    const app = await buildFastifyApp({
      db: conn.db,
      robotCommunicator: communicator,
      clock: () => FIXED_TIME,
    });

    const token = 'TOKEN123';
    const registerPromise = app.inject({
      method: 'POST',
      url: '/rest/pushcmd',
      payload: { cmd: 'register', token, robot: 'ev3dev', firmwarename: 'ev3dev' },
    });
    await new Promise((resolve) => setTimeout(resolve, 20));

    // Wrong robot type
    const wrong = await app.inject({
      method: 'POST',
      url: '/api/robot/token',
      headers: { origin: ORIGIN },
      payload: { token, robot: 'mbot' },
    });
    expect(wrong.statusCode).toBe(409);

    // Approve right robot
    const approved = await app.inject({
      method: 'POST',
      url: '/api/robot/token',
      headers: { origin: ORIGIN },
      payload: { token, robot: 'ev3dev' },
    });
    expect(approved.statusCode).toBe(200);
    await registerPromise;
    const cookie = approved.cookies[0];

    // Queue and download program
    await app.inject({
      method: 'POST',
      url: '/api/projectWorkflow',
      headers: { origin: ORIGIN, cookie: `${cookie?.name}=${cookie?.value}` },
      payload: {
        workflow: 'runnative',
        robot: 'ev3dev',
        programName: 'demo',
        language: 'en',
        configuration: ev3.presetConfigurations[0]?.configuration ?? {
          robot: 'ev3dev',
          components: {},
        },
        sourceCode: 'print("ok")',
        token,
      },
    });
    const pushDownload = await app.inject({
      method: 'POST',
      url: '/rest/pushcmd',
      payload: { cmd: 'push', token },
    });
    expect(pushDownload.json()).toEqual({ cmd: 'download' });
    const dl = await app.inject({
      method: 'POST',
      url: '/rest/download',
      payload: { token },
    });
    expect(dl.statusCode).toBe(200);

    // Exit ok (0)
    await app.inject({
      method: 'POST',
      url: '/rest/pushcmd',
      payload: { cmd: 'push', token, nepoexitvalue: 0 },
    });

    const linkRows = await conn.db.select().from(telemetryRobotLinks);
    expect(linkRows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ robot: 'ev3dev', event: 'daemon_register', occurrences: 1 }),
        expect.objectContaining({ robot: 'mbot', event: 'token_wrong_robot', occurrences: 1 }),
        expect.objectContaining({ robot: 'ev3dev', event: 'token_approved', occurrences: 1 }),
        expect.objectContaining({ robot: 'ev3dev', event: 'artifact_downloaded', occurrences: 1 }),
        expect.objectContaining({ robot: 'ev3dev', event: 'run_exit_ok', occurrences: 1 }),
      ]),
    );

    await app.close();
    await conn.close();
  });

  it('records discrete account, classroom, program, config, and legacy XML events', async () => {
    const conn = await createDatabaseClient('memory://');
    const app = await buildFastifyApp({
      db: conn.db,
      clock: () => FIXED_TIME,
    });

    const signup = await app.inject({
      method: 'POST',
      url: '/api/account/signup',
      headers: { origin: ORIGIN },
      payload: { account: 'student1', password: 'password123', ageConfirmed16: false },
    });
    expect(signup.statusCode).toBe(200);
    const cookie = signup.cookies[0];
    const authHeaders = { origin: ORIGIN, cookie: `${cookie?.name}=${cookie?.value}` };

    await app.inject({
      method: 'POST',
      url: '/api/account/login',
      headers: { origin: ORIGIN },
      payload: { account: 'student1', password: 'wrongpassword' },
    });
    await app.inject({
      method: 'GET',
      url: '/api/class/NOPE99',
    });
    await app.inject({
      method: 'POST',
      url: '/api/legacy/migrate-xml',
      headers: { origin: ORIGIN },
      payload: { xml: '<block_set><instance></instance></block_set>', robot: 'ev3dev' },
    });

    const created = await app.inject({
      method: 'POST',
      url: '/api/programs',
      headers: authHeaders,
      payload: {
        name: 'my_prog',
        draft: {
          v: 1,
          robot: 'ev3dev',
          program: { blocks: { languageVersion: 0, blocks: [] } },
        },
      },
    });
    expect(created.statusCode).toBe(200);
    const programId = created.json<{ program: { id: string } }>().program.id;

    await app.inject({
      method: 'GET',
      url: `/api/programs/${programId}`,
      headers: authHeaders,
    });
    await app.inject({
      method: 'POST',
      url: `/api/programs/${programId}/copy`,
      headers: authHeaders,
      payload: { name: 'my_copy' },
    });
    await app.inject({
      method: 'DELETE',
      url: `/api/programs/${programId}`,
      headers: authHeaders,
    });
    await app.inject({
      method: 'PUT',
      url: '/api/configurations',
      headers: authHeaders,
      payload: {
        name: 'my_cfg',
        robot: 'ev3dev',
        configuration: { robot: 'ev3dev', components: {} },
      },
    });

    const events = await conn.db.select().from(telemetryEvents);
    expect(events).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ event: 'signup_under16', robot: '', occurrences: 1 }),
        expect.objectContaining({ event: 'login_account_failed', robot: '', occurrences: 1 }),
        expect.objectContaining({ event: 'class_lookup_not_found', robot: '', occurrences: 1 }),
        expect.objectContaining({ event: 'legacy_xml_migrated', robot: 'ev3dev', occurrences: 1 }),
        expect.objectContaining({ event: 'program_created', robot: 'ev3dev', occurrences: 1 }),
        expect.objectContaining({ event: 'program_opened', robot: 'ev3dev', occurrences: 1 }),
        expect.objectContaining({ event: 'program_copied_own', robot: 'ev3dev', occurrences: 1 }),
        expect.objectContaining({ event: 'program_deleted', robot: 'ev3dev', occurrences: 1 }),
        expect.objectContaining({ event: 'config_saved', robot: 'ev3dev', occurrences: 1 }),
      ]),
    );

    await app.close();
    await conn.close();
  });
});
