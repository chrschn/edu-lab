import {
  getPresetConfiguration,
  resetPlatformAvailability,
  setPlatformAvailability,
} from '@edulab/platforms';
import type { CompileRequest } from '@edulab/protocol';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildFastifyApp,
  computeLegacySha1Hex,
  createDatabaseClient,
  loadPlatformAvailabilityConfig,
  migrateHsqldbScriptContent,
  users,
  validateServerStartupConfig,
} from '../index.js';
import { eq } from 'drizzle-orm';
import { MAX_CONCURRENT_COMPILES_PER_IP } from '../routes/workflow_routes.js';
import { sessionCookie } from './test_session.js';

describe('@edulab/api (Fastify + Drizzle PGlite + Legacy HSQLDB Migration)', () => {
  it('migrates legacy HSQLDB .script dump, verifies legacy SHA-1 password, and transparently upgrades hash on login', async () => {
    const conn = await createDatabaseClient('memory://');
    try {
      const saltHex = '0011223344556677';
      const plainPass = 'SecretPass123!';
      const sha1Hex = computeLegacySha1Hex(saltHex, plainPass);
      const legacyPassField = `${saltHex}:${sha1Hex}`;

      const sampleHsqldbScript = [
        `INSERT INTO USER VALUES(10,'teacher1','${legacyPassField}','teacher@school.de','TEACHER','2022-01-01 00:00:00','2022-01-02 00:00:00','','Ada Lovelace',FALSE,TRUE,NULL)`,
        `INSERT INTO USER VALUES(11,'classA:student1','${legacyPassField}',NULL,'STUDENT','2022-01-01 00:00:00','2022-01-02 00:00:00','','Student One',TRUE,TRUE,50)`,
        `INSERT INTO USERGROUP VALUES(50,'classA',10,'READ','2022-01-01 00:00:00')`,
        `INSERT INTO CONFIGURATION_DATA VALUES('hash_abc','<block_set robottype="calliope"><instance x="10" y="20"><block type="robConf_key" id="k1"><field name="NAME">A</field><field name="PIN1">A</field></block></instance></block_set>')`,
        `INSERT INTO CONFIGURATION VALUES(1,'MyCallibotConf',10,'calliope2017NoBlue','hash_abc','2022-01-01 00:00:00','2022-01-01 00:00:00')`,
        `INSERT INTO PROGRAM VALUES(100,'HelloProg',10,'<block_set robottype="calliope2017NoBlue"><instance x="10" y="10"><block type="robControls_start" id="s1"></block><block type="robActions_display_text" id="d1"><field name="TYPE">TEXT</field><value name="OUT"><block type="text" id="t1"><field name="TEXT">Hi</field></block></value></block></instance></block_set>','2022-01-01 00:00:00','2022-01-01 00:00:00','2022-01-01 00:00:00',TRUE,3,'',0,'calliope2017NoBlue',10,'MyCallibotConf','hash_abc',5,2)`,
        `INSERT INTO CONFIGURATION VALUES(2,'LegacyEv3',10,'ev3lejosv1','hash_abc','2022-01-01 00:00:00','2022-01-01 00:00:00')`,
        `INSERT INTO PROGRAM VALUES(101,'LejosProg',10,'<block_set robottype="ev3lejosv1"/>','2022-01-01 00:00:00','2022-01-01 00:00:00','2022-01-01 00:00:00',TRUE,1,'',0,'ev3lejosv1',10,NULL,NULL,0,0)`,
        `INSERT INTO PROGRAM VALUES(102,'WedoProg',10,'<block_set robottype="wedo"/>','2022-01-01 00:00:00','2022-01-01 00:00:00','2022-01-01 00:00:00',TRUE,1,'',0,'wedo',10,NULL,NULL,0,0)`,
        `INSERT INTO USER_PROGRAM VALUES(1,11,100,'READ')`,
        `INSERT INTO USER_PROGRAM VALUES(2,10,101,'READ')`,
        `INSERT INTO USERGROUP_PROGRAM VALUES(1,50,100,'READ')`,
      ].join('\n');

      const report = await migrateHsqldbScriptContent(sampleHsqldbScript, conn.db);
      expect(report).toMatchObject({
        usersMigrated: 1,
        groupMembersSkipped: 1,
        groupsSkipped: 1,
        configurationsMigrated: 1,
        programsMigrated: 1,
        // Robots the lab won't run, retired or not, are left out, with their shares.
        otherRobotsSkipped: {
          ev3lejosv1: { configurations: 1, programs: 1 },
          wedo: { configurations: 0, programs: 1 },
        },
        // The share went to the skipped group member.
        programSharesMigrated: 0,
      });

      const app = await buildFastifyApp({ db: conn.db });

      // Verify /api/init returns all 31 active robot plugins
      const initRes = await app.inject({ method: 'GET', url: '/api/init' });
      expect(initRes.statusCode).toBe(200);
      expect(initRes.json<{ robots: unknown[] }>().robots).toHaveLength(31);

      // teacher1 logs in with the original password, which is upgraded to plain scrypt
      const loginRes = await app.inject({
        method: 'POST',
        url: '/api/account/login',
        headers: { origin: 'http://localhost:80' },
        payload: { account: 'teacher1', password: plainPass },
      });
      expect(loginRes.statusCode).toBe(200);
      const cookie = sessionCookie(loginRes);
      const [teacher] = await conn.db.select().from(users).where(eq(users.account, 'teacher1'));
      expect(teacher.hashAlgorithm).toBe('scrypt');
      expect(teacher.legacySaltHex).toBeNull();
      // An activated account with an email counts as verified.
      expect(teacher.emailVerifiedAt).not.toBeNull();
      expect(new Date(teacher.createdAt).toISOString()).toBe('2022-01-01T00:00:00.000Z');

      const confRes = await app.inject({
        method: 'GET',
        url: '/api/configurations',
        headers: { cookie },
      });
      const { configurations } = confRes.json<{ configurations: Array<{ name: string }> }>();
      expect(configurations.map((c) => c.name)).toEqual(['MyCallibotConf']);

      const progRes = await app.inject({
        method: 'GET',
        url: '/api/programs',
        headers: { cookie },
      });
      const { programs } = progRes.json<{
        programs: Array<{ id: string; name: string; versionCount: number }>;
      }>();
      expect(programs).toMatchObject([{ name: 'HelloProg', versionCount: 1 }]);

      // The imported program opens with its blocks, as draft and as its first version.
      const open = await app.inject({
        method: 'GET',
        url: `/api/programs/${programs[0].id}`,
        headers: { cookie },
      });
      expect(JSON.stringify(open.json())).toContain('robActions_display_text');
      const [student] = await conn.db
        .select()
        .from(users)
        .where(eq(users.account, 'classA:student1'));
      expect(student).toBeUndefined();
    } finally {
      await conn.close();
    }
  });
});

interface InitResponse {
  defaultRobot: string;
  robots: Array<{ id: string }>;
}

describe('platform availability', () => {
  afterEach(() => {
    resetPlatformAvailability();
  });

  it('reads the repository configuration', () => {
    const config = loadPlatformAvailabilityConfig();
    expect(config.defaultVisibility).toBe('hidden');
  });

  it('lists only visible robots and treats disabled ones as unknown', async () => {
    const conn = await createDatabaseClient('memory://');
    try {
      const app = await buildFastifyApp({
        db: conn.db,
        platformAvailability: {
          defaultVisibility: 'hidden',
          platforms: { mbot: 'visible', ev3dev: 'visible', microbit: 'disabled' },
        },
      });

      const initRes = await app.inject({ method: 'GET', url: '/api/init' });
      const init = initRes.json<InitResponse>();
      expect(init.robots.map((r) => r.id).sort()).toEqual(['ev3dev', 'mbot']);
      // The first robot in the list is the default.
      expect(init.defaultRobot).toBe(init.robots[0]?.id);

      const workflow = (robot: string) =>
        app.inject({
          method: 'POST',
          url: '/api/projectWorkflow',
          headers: { origin: 'http://localhost:80' },
          payload: {
            workflow: 'showsource',
            robot,
            configuration: getPresetConfiguration('calliope2016').configuration,
          },
        });
      expect((await workflow('microbit')).statusCode).toBe(404);
      expect((await workflow('calliope2016')).statusCode).toBe(200);

      const signUp = await app.inject({
        method: 'POST',
        url: '/api/account/signup',
        headers: { origin: 'http://localhost:80' },
        payload: { account: 'ada', password: 'long enough', ageConfirmed16: true },
      });
      const saveRes = await app.inject({
        method: 'POST',
        url: '/api/programs',
        headers: { origin: 'http://localhost:80', cookie: sessionCookie(signUp) },
        payload: { name: 'Prog', draft: { v: 1, robot: 'microbit', program: {} } },
      });
      expect(saveRes.statusCode).toBe(400);
    } finally {
      await conn.close();
    }
  });

  it('hides stored programs and configurations and blocks group creation once a robot is disabled', async () => {
    const conn = await createDatabaseClient('memory://');
    try {
      const app = await buildFastifyApp({
        db: conn.db,
        platformAvailability: {
          defaultVisibility: 'visible',
          platforms: {},
        },
      });
      const microbitConfig = getPresetConfiguration('microbit').configuration;
      const signUp = await app.inject({
        method: 'POST',
        url: '/api/account/signup',
        headers: { origin: 'http://localhost:80' },
        payload: { account: 'teacher', password: 'long enough', ageConfirmed16: true },
      });
      const cookie = sessionCookie(signUp);
      await conn.db
        .update(users)
        .set({ email: 'teacher@example.org', emailVerifiedAt: new Date() })
        .where(eq(users.account, 'teacher'));

      const createdProg = await app.inject({
        method: 'POST',
        url: '/api/programs',
        headers: { origin: 'http://localhost:80', cookie },
        payload: { name: 'MicroProg', draft: { v: 1, robot: 'microbit', program: {} } },
      });
      expect(createdProg.statusCode).toBe(200);
      const progId = createdProg.json<{ program: { id: string } }>().program.id;

      const createdConf = await app.inject({
        method: 'PUT',
        url: '/api/configurations',
        headers: { origin: 'http://localhost:80', cookie },
        payload: { name: 'MicroConf', robot: 'microbit', configuration: microbitConfig },
      });
      expect(createdConf.statusCode).toBe(200);

      setPlatformAvailability({
        defaultVisibility: 'visible',
        platforms: { microbit: 'disabled' },
      });

      const listProgs = await app.inject({
        method: 'GET',
        url: '/api/programs?robot=microbit',
        headers: { cookie },
      });
      expect(listProgs.statusCode).toBe(200);
      expect(listProgs.json<{ programs: unknown[] }>().programs).toEqual([]);

      const listConfs = await app.inject({
        method: 'GET',
        url: '/api/configurations?robot=microbit',
        headers: { cookie },
      });
      expect(listConfs.statusCode).toBe(200);
      expect(listConfs.json<{ configurations: unknown[] }>().configurations).toEqual([]);

      const versionRes = await app.inject({
        method: 'POST',
        url: `/api/programs/${progId}/versions`,
        headers: { origin: 'http://localhost:80', cookie },
        payload: { trigger: 'save', program: { v: 1, robot: 'microbit', program: {} } },
      });
      expect(versionRes.statusCode).toBe(404);

      const groupRes = await app.inject({
        method: 'POST',
        url: '/api/groups',
        headers: { origin: 'http://localhost:80', cookie },
        payload: { name: 'Class 5a', robot: 'microbit', members: ['Mia'] },
      });
      expect(groupRes.statusCode).toBe(400);
    } finally {
      await conn.close();
    }
  });
});

describe('project workflow', () => {
  it('tells why a program was not compiled', async () => {
    const conn = await createDatabaseClient('memory://');
    try {
      const jobs: CompileRequest[] = [];
      const app = await buildFastifyApp({
        db: conn.db,
        compilerRunner: {
          compile: (job) => {
            jobs.push(job);
            return Promise.resolve({
              success: false,
              binaryExtension: 'hex',
              compilerOutput: 'program.cpp:1:1: error: …',
              error: 'FAILED',
            });
          },
        },
      });
      const res = await app.inject({
        method: 'POST',
        url: '/api/projectWorkflow',
        headers: { origin: 'http://localhost:80' },
        payload: {
          workflow: 'compilenative',
          robot: 'calliope2016',
          configuration: getPresetConfiguration('calliope2016').configuration,
          sourceCode: 'nonsense',
        },
      });
      expect(jobs).toMatchObject([{ robot: 'calliope2016', sourceCode: 'nonsense' }]);
      expect(res.json()).toMatchObject({
        rc: 'error',
        compileError: 'FAILED',
        compilerOut: 'program.cpp:1:1: error: …',
      });
    } finally {
      await conn.close();
    }
  });

  it('generates code that speaks in the requested UI language', async () => {
    const conn = await createDatabaseClient('memory://');
    try {
      const app = await buildFastifyApp({ db: conn.db });
      const res = await app.inject({
        method: 'POST',
        url: '/api/projectWorkflow',
        headers: { origin: 'http://localhost:80' },
        payload: {
          workflow: 'showsource',
          robot: 'ev3dev',
          language: 'de',
          configuration: getPresetConfiguration('ev3dev').configuration,
          programJson: {
            blocks: {
              languageVersion: 0,
              blocks: [
                {
                  type: 'robControls_start',
                  id: 'start',
                  next: { block: { type: 'robActions_sayText', id: 'say' } },
                },
              ],
            },
          },
        },
      });
      expect(res.statusCode).toBe(200);
      expect(res.json<{ sourceCode: string }>().sourceCode).toContain('hal.setLanguage("de")');
    } finally {
      await conn.close();
    }
  });

  it('caps concurrent in-flight C++ compile jobs per client IP without gating non-C++ targets', async () => {
    const conn = await createDatabaseClient('memory://');
    try {
      const releases: Array<() => void> = [];
      const app = await buildFastifyApp({
        db: conn.db,
        compilerRunner: {
          compile: (job: CompileRequest) =>
            job.robot === 'ev3dev'
              ? Promise.resolve({
                  success: true,
                  compiledBase64: 'AA==',
                  binaryExtension: 'py',
                  compilerOutput: 'ok',
                })
              : new Promise((resolve) => {
                  releases.push(() =>
                    resolve({
                      success: true,
                      compiledBase64: 'AA==',
                      binaryExtension: 'hex',
                      compilerOutput: 'ok',
                    }),
                  );
                }),
        },
      });
      const payload = {
        workflow: 'compilenative',
        robot: 'calliope2016',
        configuration: getPresetConfiguration('calliope2016').configuration,
        sourceCode: 'int main() {}',
      };
      const pending = Array.from({ length: MAX_CONCURRENT_COMPILES_PER_IP + 1 }, () =>
        app.inject({
          method: 'POST',
          url: '/api/projectWorkflow',
          headers: { origin: 'http://localhost:80' },
          payload,
        }),
      );
      while (releases.length < MAX_CONCURRENT_COMPILES_PER_IP) {
        await new Promise((r) => setTimeout(r, 5));
      }
      // Non-C++ workflows (such as ev3dev packaging) still succeed while C++ slots are full.
      const nonCpp = await app.inject({
        method: 'POST',
        url: '/api/projectWorkflow',
        headers: { origin: 'http://localhost:80' },
        payload: {
          workflow: 'compilenative',
          robot: 'ev3dev',
          configuration: getPresetConfiguration('ev3dev').configuration,
          sourceCode: 'print(1)',
        },
      });
      expect(nonCpp.statusCode).toBe(200);

      for (const release of releases) release();
      const responses = await Promise.all(pending);
      expect(responses.filter((r) => r.statusCode === 200)).toHaveLength(
        MAX_CONCURRENT_COMPILES_PER_IP,
      );
      expect(responses.filter((r) => r.statusCode === 429)).toHaveLength(1);
    } finally {
      await conn.close();
    }
  });

  it('fails closed on missing production startup settings unless --dev is passed', () => {
    const baseEnv = {
      DATABASE_URL: 'postgresql://user:pass@127.0.0.1:5432/edulab',
      TRUST_PROXY: '127.0.0.1',
      EDU_LAB_PICTURE_KEY: Buffer.alloc(32, 7).toString('base64'),
      EDU_LAB_PUBLIC_BASE_URL: 'https://lab.example.org',
    };
    const mail = {
      host: 'smtp.example.org',
      port: 587,
      secure: false,
      requireTLS: true,
      from: 'noreply@example.org',
    };
    expect(() => validateServerStartupConfig({}, ['node', 'server.ts'], mail)).toThrow(
      'DATABASE_URL',
    );
    expect(() =>
      validateServerStartupConfig(
        { ...baseEnv, TRUST_PROXY: 'false' },
        ['node', 'server.ts'],
        mail,
      ),
    ).toThrow('TRUST_PROXY');
    expect(() =>
      validateServerStartupConfig(
        { ...baseEnv, EDU_LAB_PICTURE_KEY: undefined },
        ['node', 'server.ts'],
        mail,
      ),
    ).toThrow('EDU_LAB_PICTURE_KEY');
    expect(() => validateServerStartupConfig(baseEnv, ['node', 'server.ts'], undefined)).toThrow(
      'mail.json',
    );
    expect(() =>
      validateServerStartupConfig(
        { ...baseEnv, EDU_LAB_PUBLIC_BASE_URL: undefined },
        ['node', 'server.ts'],
        mail,
      ),
    ).toThrow('EDU_LAB_PUBLIC_BASE_URL');
    expect(validateServerStartupConfig(baseEnv, ['node', 'server.ts'], mail)).toMatchObject({
      dev: false,
      trustProxy: ['127.0.0.1'],
    });
    expect(
      validateServerStartupConfig({}, ['node', 'server.ts', '--dev'], undefined),
    ).toMatchObject({ dev: true });
  });
});
