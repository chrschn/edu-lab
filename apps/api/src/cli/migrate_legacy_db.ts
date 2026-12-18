import * as fs from 'node:fs';
import { migrateLegacyXml } from '@edulab/core-ast';
import { ALL_ROBOT_PLATFORMS } from '@edulab/platforms';
import type { RobotId, SharedProgram } from '@edulab/protocol';
import { DEFAULT_ROBOT_ID, isRobotId, ShareRelationSchema, UserRoleSchema } from '@edulab/protocol';
import { wrapLegacyPasswordHash } from '../auth/password.js';
import type { AppDatabase } from '../db/client.js';
import { createDatabaseClient, isUniqueViolation } from '../db/client.js';
import { configurations, programs, programShares, programVersions, users } from '../db/schema.js';
import {
  packJson,
  storeConfigurationContent,
  storeProgramContent,
} from '../storage/content_store.js';

/** Parses an HSQLDB timestamp (`'2022-01-01 00:00:00'` or ISO), or `undefined` if invalid. */
function parseLegacyTimestamp(value: unknown): Date | undefined {
  // `undefined` lets Drizzle use the column default.
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const isoCandidate = trimmed.includes('T') ? trimmed : `${trimmed.replace(' ', 'T')}Z`;
  const parsed = new Date(isoCandidate);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

/** Parses the values of an HSQLDB `VALUES(...)` tuple. */
function parseHsqldbValuesTuple(tupleRaw: string): Array<string | number | boolean | null> {
  const values: Array<string | number | boolean | null> = [];
  let i = 0;
  const n = tupleRaw.length;

  while (i < n) {
    while (i < n && /\s/.test(tupleRaw[i])) i++;
    if (i >= n) break;

    // A quoted string, with `''` for a quote.
    if (tupleRaw[i] === "'") {
      i++;
      let str = '';
      while (i < n) {
        if (tupleRaw[i] === "'") {
          if (i + 1 < n && tupleRaw[i + 1] === "'") {
            str += "'";
            i += 2;
            continue;
          }
          i++;
          break;
        }
        str += tupleRaw[i++];
      }
      // Decode HSQLDB \uXXXX escapes
      const decoded = str.replace(/\\u([0-9a-fA-F]{4})/g, (_, hex: string) =>
        // The pattern only matches four hex digits, so parseInt cannot ignore trailing garbage.
        String.fromCharCode(parseInt(hex, 16)),
      );
      values.push(decoded);
      while (i < n && /\s/.test(tupleRaw[i])) i++;
      if (tupleRaw[i] === ',') i++;
    } else {
      let token = '';
      while (i < n && tupleRaw[i] !== ',') {
        token += tupleRaw[i++];
      }
      if (tupleRaw[i] === ',') i++;
      const trimmed = token.trim();
      if (trimmed.toUpperCase() === 'NULL') {
        values.push(null);
      } else if (trimmed.toUpperCase() === 'TRUE') {
        values.push(true);
      } else if (trimmed.toUpperCase() === 'FALSE') {
        values.push(false);
      } else {
        const num = Number(trimmed);
        values.push(Number.isFinite(num) ? num : trimmed);
      }
    }
  }
  return values;
}

/**
 * The robots whose legacy programs and configurations are migrated: those EDU Lab launches with or
 * plans to. The others' are left out, as the lab won't run them.
 */
export const MIGRATED_ROBOTS: ReadonlySet<RobotId> = new Set<RobotId>([
  'calliope2017NoBlue',
  'calliope2017',
  'calliope2016',
  'calliopev3',
  'microbit',
  'microbitv2',
  'uno',
  'nano',
  'mega',
  'mbot',
  'mbot2',
  'rob3rta',
  'bob3',
  'ev3dev',
  'ev3pybricks',
  'xNN',
  'spike',
  'spikePybricks',
  'edisonv3',
]);

/** Whether the legacy robot name is that of a robot whose programs are migrated. */
function isMigratedRobot(robot: string): robot is RobotId {
  return isRobotId(robot) && MIGRATED_ROBOTS.has(robot);
}

export interface MigrationReport {
  usersMigrated: number;
  /** Members of legacy groups, which teachers create anew. */
  groupMembersSkipped: number;
  groupsSkipped: number;
  configurationsMigrated: number;
  programsMigrated: number;
  /** Programs of skipped group members, and duplicates of a name. */
  programsSkipped: number;
  /** Configurations and programs left out per robot, as it isn't one of `MIGRATED_ROBOTS`. */
  otherRobotsSkipped: Record<string, { configurations: number; programs: number }>;
  programSharesMigrated: number;
  errors: string[];
}

/**
 * Migrates the content of a legacy HSQLDB `.script` file into the database. Groups and their
 * members are left out, as are pending email confirmations, password resets, and the programs and
 * configurations of robots outside `MIGRATED_ROBOTS`.
 */
export async function migrateHsqldbScriptContent(
  scriptContent: string,
  db: AppDatabase,
): Promise<MigrationReport> {
  const report: MigrationReport = {
    usersMigrated: 0,
    groupMembersSkipped: 0,
    groupsSkipped: 0,
    configurationsMigrated: 0,
    programsMigrated: 0,
    programsSkipped: 0,
    otherRobotsSkipped: {},
    programSharesMigrated: 0,
    errors: [],
  };

  const legacyUserIdToUuid = new Map<number, string>();
  const seenOwnAccounts = new Set<string>();
  const legacyProgramIdToUuid = new Map<number, string>();
  const legacyRobotIdToName = new Map<number, string>();
  const likesByLegacyProgramId = new Map<number, number>();
  const configHashToXml = new Map<string, string>();
  const rawConfigRows: Array<Array<string | number | boolean | null>> = [];
  const rawProgramRows: Array<Array<string | number | boolean | null>> = [];
  const rawUserProgramRows: Array<Array<string | number | boolean | null>> = [];

  const resolveRobotName = (rawRobotField: unknown): string => {
    const byId =
      typeof rawRobotField === 'number' ? legacyRobotIdToName.get(rawRobotField) : undefined;
    if (byId !== undefined) return byId;
    const str =
      typeof rawRobotField === 'string' || typeof rawRobotField === 'number'
        ? String(rawRobotField)
        : DEFAULT_ROBOT_ID;
    return legacyRobotIdToName.get(Number(str)) ?? (str || DEFAULT_ROBOT_ID);
  };

  const skipOtherRobot = (robot: string, kind: 'configurations' | 'programs'): void => {
    const skipped = (report.otherRobotsSkipped[robot] ??= { configurations: 0, programs: 0 });
    skipped[kind]++;
  };

  const lines = scriptContent.split(/\r?\n/);
  const insertRegex =
    /^INSERT\s+INTO\s+(?:PUBLIC\.)?"?([A-Za-z0-9_]+)"?\s+VALUES\s*\(([\s\S]*)\)\s*;?\s*$/i;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line.toUpperCase().startsWith('INSERT INTO')) continue;
    const match = insertRegex.exec(line);
    if (!match) continue;

    const table = match[1].toUpperCase();
    const tuple = parseHsqldbValuesTuple(match[2]);

    switch (table) {
      case 'ROBOT': {
        // ROBOT: ID(0), NAME(1), CREATED(2), TAGS(3), ICON_NUMBER(4)
        const robotId = Number(tuple[0]);
        const robotName = String(tuple[1] ?? '');
        if (Number.isFinite(robotId) && robotName) {
          legacyRobotIdToName.set(robotId, robotName);
        }
        break;
      }
      case 'USER': {
        // Legacy USER columns: ID(0), ACCOUNT(1), PASSWORD(2), EMAIL(3), ROLE(4), CREATED(5), LAST_LOGIN(6), TAGS(7), USERNAME(8), YOUNGER_THEN_14(9), ACTIVATED(10), USERGROUP_ID(11)
        if (tuple[11] !== null && tuple[11] !== undefined) {
          report.groupMembersSkipped++;
          break;
        }
        const legacyId = Number(tuple[0]);
        const account = String(tuple[1] ?? '');
        const normalizedAccount = account.toLowerCase();
        if (seenOwnAccounts.has(normalizedAccount)) {
          report.errors.push(
            `Skipped case-colliding legacy account "${account}" (ID ${legacyId}).`,
          );
          break;
        }
        const rawPassword = String(tuple[2] ?? '');
        const email = tuple[3] ? String(tuple[3]) : null;
        const role = UserRoleSchema.catch('STUDENT').parse(tuple[4]);
        const createdAt = parseLegacyTimestamp(tuple[5]);
        const lastLoginAt = parseLegacyTimestamp(tuple[6]) ?? null;
        const userName = String(tuple[8] ?? '');
        const youngerThan14 = Boolean(tuple[9]);
        // An activated account with an email address had confirmed it.
        const emailVerifiedAt = tuple[10] && email ? (createdAt ?? new Date()) : null;

        const wrapped = wrapLegacyPasswordHash(rawPassword);
        try {
          const [inserted] = await db
            .insert(users)
            .values({
              legacyId,
              account,
              passwordHash: wrapped.passwordHash,
              legacySaltHex: wrapped.legacySaltHex,
              hashAlgorithm: wrapped.hashAlgorithm,
              email,
              emailVerifiedAt,
              userName,
              role,
              youngerThan14,
              // Despite its name, the legacy box read "I am younger than 16", and those users gave
              // their parents' address, which is what a missing age confirmation means here too.
              ageConfirmed16: !youngerThan14,
              ...(createdAt ? { createdAt } : {}),
              lastLoginAt,
            })
            .returning({ id: users.id });

          seenOwnAccounts.add(normalizedAccount);
          legacyUserIdToUuid.set(legacyId, inserted.id);
          report.usersMigrated++;
        } catch (error) {
          if (isUniqueViolation(error)) {
            report.errors.push(`Skipped duplicate legacy account "${account}" (ID ${legacyId}).`);
            break;
          }
          throw error;
        }
        break;
      }
      case 'USERGROUP':
        report.groupsSkipped++;
        break;
      case 'CONFIGURATION_DATA': {
        // CONFIGURATION_DATA: CONFIGURATION_HASH(0), CONFIGURATION_TEXT(1)
        const hash = String(tuple[0] ?? '');
        const xml = String(tuple[1] ?? '');
        if (hash) configHashToXml.set(hash, xml);
        break;
      }
      case 'CONFIGURATION':
        rawConfigRows.push(tuple);
        break;
      case 'PROGRAM':
        rawProgramRows.push(tuple);
        break;
      case 'USER_PROGRAM':
        rawUserProgramRows.push(tuple);
        break;
      case 'USER_PROGRAM_LIKE': {
        // USER_PROGRAM_LIKE: ID(0), USER_ID(1), PROGRAM_ID(2), CREATED(3), MARK(4), COMMENT(5)
        const progId = Number(tuple[2]);
        if (Number.isFinite(progId)) {
          likesByLegacyProgramId.set(progId, (likesByLegacyProgramId.get(progId) ?? 0) + 1);
        }
        break;
      }
      default:
        break;
    }
  }

  // Insert CONFIGURATION rows joined with CONFIGURATION_DATA
  for (const row of rawConfigRows) {
    // CONFIGURATION: ID(0), NAME(1), OWNER_ID(2), ROBOT_ID(3), CONFIGURATION_HASH(4), CREATED(5), LAST_CHANGED(6)
    const name = String(row[1] ?? 'Standard');
    const ownerUuid = legacyUserIdToUuid.get(Number(row[2]));
    const robot = resolveRobotName(row[3]);
    const configHash = String(row[4] ?? '');
    const createdAt = parseLegacyTimestamp(row[5]);
    const updatedAt = parseLegacyTimestamp(row[6]) ?? createdAt;
    if (!ownerUuid) continue;
    if (!isMigratedRobot(robot)) {
      skipOtherRobot(robot, 'configurations');
      continue;
    }

    const xml = configHashToXml.get(configHash) ?? '';
    const migrated = xml ? migrateLegacyXml(xml, robot).configuration : { robot, components: {} };

    const contentHash = await storeConfigurationContent(db, robot, migrated);
    const inserted = await db
      .insert(configurations)
      .values({
        name,
        robot,
        ownerId: ownerUuid,
        contentHash,
        ...(createdAt ? { createdAt } : {}),
        ...(updatedAt ? { updatedAt } : {}),
      })
      .onConflictDoNothing()
      .returning({ id: configurations.id });
    if (inserted.length > 0) report.configurationsMigrated++;
  }

  // Insert PROGRAM rows, converting their XML to a draft and its first version
  for (const row of rawProgramRows) {
    // PROGRAM: ID(0), NAME(1), OWNER_ID(2), PROGRAM_TEXT(3), CREATED(4), LAST_CHANGED(5), LAST_CHECKED(6), LAST_ERRORFREE(7), NUMBER_OF_BLOCKS(8), TAGS(9), ICON_NUMBER(10), ROBOT_ID(11), AUTHOR_ID(12), CONFIG_NAME(13), CONFIG_HASH(14), HITS(15), LIKES(16)
    const legacyId = Number(row[0]);
    const name = String(row[1] ?? 'NEPOprog');
    const ownerUuid = legacyUserIdToUuid.get(Number(row[2]));
    const programXml = String(row[3] ?? '');
    const createdAt = parseLegacyTimestamp(row[4]);
    const updatedAt = parseLegacyTimestamp(row[5]) ?? createdAt;
    const tags = String(row[9] ?? '');
    const iconNumber = Number(row[10] ?? 0);
    const robot = resolveRobotName(row[11]);
    const authorUuid = legacyUserIdToUuid.get(Number(row[12])) ?? ownerUuid ?? null;
    const configHash = row[14] ? String(row[14]) : null;
    const galleryHits = Number(row[15] ?? 0);
    const galleryLikes = Number(row[16] ?? 0) + (likesByLegacyProgramId.get(legacyId) ?? 0);

    if (!ownerUuid) {
      report.programsSkipped++;
      continue;
    }
    if (!isMigratedRobot(robot)) {
      skipOtherRobot(robot, 'programs');
      continue;
    }

    const migratedProg = migrateLegacyXml(programXml, robot);
    const confXml = configHash ? configHashToXml.get(configHash) : undefined;
    const migratedConf = confXml
      ? migrateLegacyXml(confXml, robot).configuration
      : migratedProg.configuration;
    const draft: SharedProgram = {
      v: 1,
      robot,
      configuration: migratedConf,
      program: { ...migratedProg.programWorkspace },
    };
    if (migratedProg.neuralNetwork) draft.neuralNetwork = migratedProg.neuralNetwork;
    // Legacy programs don't store their extensions; one using a network needs `nn`.
    const manifest = ALL_ROBOT_PLATFORMS.find((m) => m.id === draft.robot);
    if (
      migratedProg.usesNeuralNetwork &&
      manifest?.supportedExtensions.includes('nn') &&
      !manifest.builtinExtensions?.includes('nn')
    ) {
      draft.extensions = ['nn'];
    }

    const inserted = await db
      .insert(programs)
      .values({
        legacyId,
        name,
        robot,
        ownerId: ownerUuid,
        authorId: authorUuid,
        draft: await packJson(draft),
        tags,
        iconNumber,
        galleryHits,
        galleryLikes,
        ...(createdAt ? { createdAt } : {}),
        ...(updatedAt ? { updatedAt } : {}),
      })
      .onConflictDoNothing()
      .returning({ id: programs.id });
    const programId = inserted[0]?.id;
    if (!programId) {
      report.programsSkipped++;
      continue;
    }
    const { hash } = await storeProgramContent(db, draft);
    await db.insert(programVersions).values({
      programId,
      contentHash: hash,
      trigger: 'import',
      ...(updatedAt ? { createdAt: updatedAt } : {}),
    });

    legacyProgramIdToUuid.set(legacyId, programId);
    report.programsMigrated++;
  }

  // Insert USER_PROGRAM shares
  for (const row of rawUserProgramRows) {
    // USER_PROGRAM: ID(0), USER_ID(1), PROGRAM_ID(2), RELATION(3)
    const userUuid = legacyUserIdToUuid.get(Number(row[1]));
    const progUuid = legacyProgramIdToUuid.get(Number(row[2]));
    const relation = ShareRelationSchema.catch('READ').parse(row[3]);
    if (userUuid && progUuid) {
      await db.insert(programShares).values({
        userId: userUuid,
        programId: progUuid,
        relation,
      });
      report.programSharesMigrated++;
    }
  }

  return report;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const scriptPath = process.argv[2];
  if (!scriptPath) {
    console.error('Usage: pnpm run migrate:legacy <path-to-openroberta-db.script>');
    process.exit(1);
  }
  const conn = await createDatabaseClient(process.env.DATABASE_URL || './.local-data/pgdata');
  try {
    const content = fs.readFileSync(scriptPath, 'utf8');
    const report = await migrateHsqldbScriptContent(content, conn.db);
    console.log('Legacy HSQLDB Migration Complete:', JSON.stringify(report, null, 2));
  } finally {
    await conn.close();
  }
}
