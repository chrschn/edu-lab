import { getPresetConfiguration, resetPlatformAvailability } from '@edulab/platforms';
import type { CompileRequest } from '@edulab/protocol';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildFastifyApp,
  computeLegacySha1Hex,
  createDatabaseClient,
  loadPlatformAvailabilityConfig,
  migrateHsqldbScriptContent,
  userGroups,
  users,
} from '../index.js';
import { eq } from 'drizzle-orm';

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
        `INSERT INTO USER_PROGRAM VALUES(1,11,100,'READ')`,
        `INSERT INTO USERGROUP_PROGRAM VALUES(1,50,100,'READ')`,
      ].join('\n');

      const report = await migrateHsqldbScriptContent(sampleHsqldbScript, conn.db);
      expect(report.usersMigrated).toBe(2);
      expect(report.userGroupsMigrated).toBe(1);
      expect(report.configurationsMigrated).toBe(1);
      expect(report.programsMigrated).toBe(1);
      expect(report.programSharesMigrated).toBe(1);
      expect(report.userGroupProgramsMigrated).toBe(1);

      const app = await buildFastifyApp({ db: conn.db });

      // Verify /api/init returns all 31 active robot plugins
      const initRes = await app.inject({ method: 'GET', url: '/api/init' });
      expect(initRes.statusCode).toBe(200);
      expect(initRes.json<{ robots: unknown[] }>().robots).toHaveLength(31);

      // Verify teacher1 can log in with their original plaintext password
      const loginRes = await app.inject({
        method: 'POST',
        url: '/api/users/login',
        payload: { account: 'teacher1', password: plainPass },
      });
      expect(loginRes.statusCode).toBe(200);
      expect(loginRes.json<{ rc: string }>().rc).toBe('ok');

      // Verify teacher1's password hash was transparently upgraded from `scrypt-over-sha1` to direct `scrypt`
      const [updatedTeacher] = await conn.db
        .select()
        .from(users)
        .where(eq(users.account, 'teacher1'));
      expect(updatedTeacher.hashAlgorithm).toBe('scrypt');
      expect(updatedTeacher.legacySaltHex).toBeNull();

      // Verify migrated cloud configuration & program are queryable via REST API
      const confRes = await app.inject({
        method: 'GET',
        url: `/api/configurations?ownerId=${updatedTeacher.id}`,
      });
      const { configurations } = confRes.json<{ configurations: Array<{ name: string }> }>();
      expect(configurations).toHaveLength(1);
      expect(configurations[0].name).toBe('MyCallibotConf');

      const progRes = await app.inject({
        method: 'GET',
        url: `/api/programs?ownerId=${updatedTeacher.id}`,
      });
      const { programs } = progRes.json<{
        programs: Array<{ name: string; galleryHits: number; galleryLikes: number }>;
      }>();
      expect(programs).toHaveLength(1);
      expect(programs[0].name).toBe('HelloProg');
      expect(programs[0].galleryHits).toBe(5);
      expect(programs[0].galleryLikes).toBe(2);

      // Verify student1 was linked to classA's userGroupId and timestamps were preserved
      const [student] = await conn.db
        .select()
        .from(users)
        .where(eq(users.account, 'classA:student1'));
      const [group] = await conn.db.select().from(userGroups).where(eq(userGroups.name, 'classA'));
      expect(student.userGroupId).toBe(group.id);
      expect(new Date(student.createdAt).toISOString()).toBe('2022-01-01T00:00:00.000Z');
      expect(student.lastLoginAt && new Date(student.lastLoginAt).toISOString()).toBe(
        '2022-01-02T00:00:00.000Z',
      );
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
      expect(init.robots.map((r) => r.id)).toEqual(['mbot', 'ev3dev']);
      expect(init.defaultRobot).toBe('mbot');

      const workflow = (robot: string) =>
        app.inject({
          method: 'POST',
          url: '/api/projectWorkflow',
          payload: {
            workflow: 'showsource',
            robot,
            configuration: getPresetConfiguration('calliope2016').configuration,
          },
        });
      expect((await workflow('microbit')).statusCode).toBe(404);
      expect((await workflow('calliope2016')).statusCode).toBe(200);

      const saveRes = await app.inject({
        method: 'POST',
        url: '/api/programs',
        payload: {
          ownerId: '00000000-0000-4000-8000-000000000000',
          name: 'Prog',
          robot: 'microbit',
          programJson: {},
          configuration: getPresetConfiguration('calliope2016').configuration,
        },
      });
      expect(saveRes.statusCode).toBe(404);
    } finally {
      await conn.close();
    }
  });
});

describe('users', () => {
  it('registers students only, records logins and rejects malformed requests', async () => {
    const conn = await createDatabaseClient('memory://');
    try {
      const app = await buildFastifyApp({ db: conn.db });
      const registerRes = await app.inject({
        method: 'POST',
        url: '/api/users/register',
        payload: { account: 'eve', password: 'secret', role: 'TEACHER' },
      });
      expect(registerRes.statusCode).toBe(200);
      expect(registerRes.json<{ user: { role: string } }>().user.role).toBe('STUDENT');

      const loginRes = await app.inject({
        method: 'POST',
        url: '/api/users/login',
        payload: { account: 'eve', password: 'secret' },
      });
      expect(loginRes.statusCode).toBe(200);
      const [eve] = await conn.db.select().from(users).where(eq(users.account, 'eve'));
      expect(eve.lastLoginAt).not.toBeNull();

      const badRes = await app.inject({
        method: 'POST',
        url: '/api/users/register',
        payload: { account: '' },
      });
      expect(badRes.statusCode).toBe(400);
    } finally {
      await conn.close();
    }
  });
});

describe('saved programs', () => {
  it('lists the programs of an owner and robot', async () => {
    const conn = await createDatabaseClient('memory://');
    try {
      const app = await buildFastifyApp({ db: conn.db });
      const registered = await app.inject({
        method: 'POST',
        url: '/api/users/register',
        payload: { account: 'ada', password: 'secret' },
      });
      const ownerId = registered.json<{ user: { id: string } }>().user.id;
      const save = (robot: string) =>
        app.inject({
          method: 'POST',
          url: '/api/programs',
          payload: {
            ownerId,
            name: `Prog ${robot}`,
            robot,
            programJson: {},
            configuration: getPresetConfiguration('calliope2016').configuration,
          },
        });
      expect((await save('calliope2016')).statusCode).toBe(200);
      expect((await save('ev3dev')).statusCode).toBe(200);
      expect((await save('noSuchRobot')).statusCode).toBe(400);
      const strangerSave = await app.inject({
        method: 'POST',
        url: '/api/programs',
        payload: {
          ownerId: '00000000-0000-4000-8000-000000000002',
          name: 'Prog',
          robot: 'ev3dev',
          programJson: {},
          configuration: getPresetConfiguration('ev3dev').configuration,
        },
      });
      expect(strangerSave.statusCode).toBe(404);

      const list = async (query: string) =>
        (await app.inject({ method: 'GET', url: `/api/programs?${query}` }))
          .json<{ programs: Array<{ name: string }> }>()
          .programs.map((p) => p.name);
      expect(await list(`ownerId=${ownerId}`)).toEqual(['Prog calliope2016', 'Prog ev3dev']);
      expect(await list(`ownerId=${ownerId}&robot=ev3dev`)).toEqual(['Prog ev3dev']);
      expect(await list('ownerId=00000000-0000-4000-8000-000000000002')).toEqual([]);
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
});
