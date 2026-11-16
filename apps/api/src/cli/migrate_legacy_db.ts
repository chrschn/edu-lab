import * as fs from 'node:fs';
import { migrateLegacyXml } from '@edulab/core-ast';
import type { RobotId } from '@edulab/protocol';
import {
  DEFAULT_ROBOT_ID,
  GroupAccessRightSchema,
  isRobotId,
  ShareRelationSchema,
  UserRoleSchema,
} from '@edulab/protocol';
import { eq } from 'drizzle-orm';
import { wrapLegacyPasswordHash } from '../auth/password.js';
import type { AppDatabase } from '../db/client.js';
import { createDatabaseClient } from '../db/client.js';
import {
  configurations,
  lostPasswords,
  pendingConfirmations,
  programs,
  programShares,
  userGroupPrograms,
  userGroups,
  users,
} from '../db/schema.js';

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
export function parseHsqldbValuesTuple(tupleRaw: string): Array<string | number | boolean | null> {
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

export interface MigrationReport {
  usersMigrated: number;
  userGroupsMigrated: number;
  configurationsMigrated: number;
  programsMigrated: number;
  programSharesMigrated: number;
  userGroupProgramsMigrated: number;
  pendingConfirmationsMigrated: number;
  lostPasswordsMigrated: number;
  errors: string[];
}

/** Migrates the content of a legacy HSQLDB `.script` file into the database. */
export async function migrateHsqldbScriptContent(
  scriptContent: string,
  db: AppDatabase,
): Promise<MigrationReport> {
  const report: MigrationReport = {
    usersMigrated: 0,
    userGroupsMigrated: 0,
    configurationsMigrated: 0,
    programsMigrated: 0,
    programSharesMigrated: 0,
    userGroupProgramsMigrated: 0,
    pendingConfirmationsMigrated: 0,
    lostPasswordsMigrated: 0,
    errors: [],
  };

  const legacyUserIdToUuid = new Map<number, string>();
  const legacyGroupIdToUuid = new Map<number, string>();
  const legacyProgramIdToUuid = new Map<number, string>();
  const legacyRobotIdToName = new Map<number, string>();
  const likesByLegacyProgramId = new Map<number, number>();
  const configHashToXml = new Map<string, string>();
  const pendingUserGroupLinks: Array<{ legacyUserId: number; legacyGroupId: number }> = [];
  const rawGroupRows: Array<Array<string | number | boolean | null>> = [];
  const rawConfigRows: Array<Array<string | number | boolean | null>> = [];
  const rawProgramRows: Array<Array<string | number | boolean | null>> = [];
  const rawUserProgramRows: Array<Array<string | number | boolean | null>> = [];
  const rawGroupProgramRows: Array<Array<string | number | boolean | null>> = [];
  const rawPendingEmailRows: Array<Array<string | number | boolean | null>> = [];
  const rawLostPasswordRows: Array<Array<string | number | boolean | null>> = [];

  const resolveRobotName = (rawRobotField: unknown): string => {
    if (typeof rawRobotField === 'number' && legacyRobotIdToName.has(rawRobotField)) {
      return legacyRobotIdToName.get(rawRobotField)!;
    }
    const str =
      typeof rawRobotField === 'string' || typeof rawRobotField === 'number'
        ? String(rawRobotField)
        : DEFAULT_ROBOT_ID;
    const asNum = Number(str);
    if (Number.isFinite(asNum) && legacyRobotIdToName.has(asNum)) {
      return legacyRobotIdToName.get(asNum)!;
    }
    return str || DEFAULT_ROBOT_ID;
  };

  // Rows keep the names of retired robots, but their programs and configurations are converted for the default robot.
  const asRobotId = (robot: string): RobotId => (isRobotId(robot) ? robot : DEFAULT_ROBOT_ID);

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
        const legacyId = Number(tuple[0]);
        const account = String(tuple[1] ?? '');
        const rawPassword = String(tuple[2] ?? '');
        const email = tuple[3] ? String(tuple[3]) : null;
        const role = UserRoleSchema.catch('STUDENT').parse(tuple[4]);
        const createdAt = parseLegacyTimestamp(tuple[5]);
        const lastLoginAt = parseLegacyTimestamp(tuple[6]) ?? null;
        const userName = String(tuple[8] ?? '');
        const youngerThan14 = Boolean(tuple[9]);
        const isActivated = Boolean(tuple[10]);
        const legacyGroupId =
          tuple[11] !== null && tuple[11] !== undefined ? Number(tuple[11]) : null;

        const wrapped = wrapLegacyPasswordHash(rawPassword);
        const [inserted] = await db
          .insert(users)
          .values({
            legacyId,
            account,
            passwordHash: wrapped.passwordHash,
            legacySaltHex: wrapped.legacySaltHex,
            hashAlgorithm: wrapped.hashAlgorithm,
            email,
            userName,
            role,
            isActivated,
            youngerThan14,
            ...(createdAt ? { createdAt } : {}),
            lastLoginAt,
          })
          .returning({ id: users.id });

        legacyUserIdToUuid.set(legacyId, inserted.id);
        if (legacyGroupId !== null) {
          pendingUserGroupLinks.push({ legacyUserId: legacyId, legacyGroupId });
        }
        report.usersMigrated++;
        break;
      }
      case 'USERGROUP':
        rawGroupRows.push(tuple);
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
      case 'USERGROUP_PROGRAM':
        rawGroupProgramRows.push(tuple);
        break;
      case 'PENDING_EMAIL_CONFIRMATIONS':
        rawPendingEmailRows.push(tuple);
        break;
      case 'LOST_PASSWORD':
        rawLostPasswordRows.push(tuple);
        break;
      default:
        break;
    }
  }

  // Insert USERGROUP rows now that Owner user UUIDs exist
  for (const row of rawGroupRows) {
    // USERGROUP: ID(0), NAME(1), OWNER_ID(2), ACCESS_RIGHT(3), CREATED(4)
    const legacyId = Number(row[0]);
    const name = String(row[1] ?? '');
    const ownerUuid = legacyUserIdToUuid.get(Number(row[2]));
    const accessRight = GroupAccessRightSchema.catch('ADMIN_READ').parse(row[3]);
    const createdAt = parseLegacyTimestamp(row[4]);
    if (!ownerUuid) continue;
    const [inserted] = await db
      .insert(userGroups)
      .values({
        legacyId,
        name,
        ownerId: ownerUuid,
        accessRight,
        ...(createdAt ? { createdAt } : {}),
      })
      .returning({ id: userGroups.id });
    legacyGroupIdToUuid.set(legacyId, inserted.id);
    report.userGroupsMigrated++;
  }

  // Link users to their migrated user groups
  for (const link of pendingUserGroupLinks) {
    const userUuid = legacyUserIdToUuid.get(link.legacyUserId);
    const groupUuid = legacyGroupIdToUuid.get(link.legacyGroupId);
    if (userUuid && groupUuid) {
      await db.update(users).set({ userGroupId: groupUuid }).where(eq(users.id, userUuid));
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

    const xml = configHashToXml.get(configHash) ?? '';
    const migrated = xml
      ? migrateLegacyXml(xml, asRobotId(robot)).configuration
      : { robot: asRobotId(robot), components: {} };

    await db.insert(configurations).values({
      name,
      robot,
      ownerId: ownerUuid,
      configHash,
      configurationJson: migrated,
      ...(createdAt ? { createdAt } : {}),
      ...(updatedAt ? { updatedAt } : {}),
    });
    report.configurationsMigrated++;
  }

  // Insert PROGRAM rows, converting their XML to Blockly JSON and a ConfigurationModel
  for (const row of rawProgramRows) {
    // PROGRAM: ID(0), NAME(1), OWNER_ID(2), PROGRAM_TEXT(3), CREATED(4), LAST_CHANGED(5), LAST_CHECKED(6), LAST_ERRORFREE(7), NUMBER_OF_BLOCKS(8), TAGS(9), ICON_NUMBER(10), ROBOT_ID(11), AUTHOR_ID(12), CONFIG_NAME(13), CONFIG_HASH(14), HITS(15), LIKES(16)
    const legacyId = Number(row[0]);
    const name = String(row[1] ?? 'NEPOprog');
    const ownerUuid = legacyUserIdToUuid.get(Number(row[2]));
    const programXml = String(row[3] ?? '');
    const createdAt = parseLegacyTimestamp(row[4]);
    const updatedAt = parseLegacyTimestamp(row[5]) ?? createdAt;
    const lastCheckedAt = parseLegacyTimestamp(row[6]) ?? null;
    const numberOfBlocks = Number(row[8] ?? 0);
    const tags = String(row[9] ?? '');
    const iconNumber = Number(row[10] ?? 0);
    const robot = resolveRobotName(row[11]);
    const authorUuid = legacyUserIdToUuid.get(Number(row[12])) ?? ownerUuid;
    const configName = row[13] ? String(row[13]) : null;
    const configHash = row[14] ? String(row[14]) : null;
    const galleryHits = Number(row[15] ?? 0);
    const galleryLikes = Number(row[16] ?? 0) + (likesByLegacyProgramId.get(legacyId) ?? 0);

    if (!ownerUuid || !authorUuid) continue;

    const migratedProg = migrateLegacyXml(programXml, asRobotId(robot));
    const confXml = configHash ? configHashToXml.get(configHash) : undefined;
    const migratedConf = confXml
      ? migrateLegacyXml(confXml, asRobotId(robot)).configuration
      : migratedProg.configuration;

    const [inserted] = await db
      .insert(programs)
      .values({
        legacyId,
        name,
        robot,
        ownerId: ownerUuid,
        authorId: authorUuid,
        programJson: migratedProg.programWorkspace,
        configName,
        configHash,
        configurationJson: migratedConf,
        numberOfBlocks,
        tags,
        iconNumber,
        galleryHits,
        galleryLikes,
        ...(createdAt ? { createdAt } : {}),
        ...(updatedAt ? { updatedAt } : {}),
        lastCheckedAt,
      })
      .returning({ id: programs.id });

    legacyProgramIdToUuid.set(legacyId, inserted.id);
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

  // Insert USERGROUP_PROGRAM shares
  for (const row of rawGroupProgramRows) {
    // USERGROUP_PROGRAM: ID(0), USERGROUP_ID(1), PROGRAM_ID(2), RELATION(3)
    const groupUuid = legacyGroupIdToUuid.get(Number(row[1]));
    const progUuid = legacyProgramIdToUuid.get(Number(row[2]));
    const relation = ShareRelationSchema.catch('READ').parse(row[3]);
    if (groupUuid && progUuid) {
      await db.insert(userGroupPrograms).values({
        userGroupId: groupUuid,
        programId: progUuid,
        relation,
      });
      report.userGroupProgramsMigrated++;
    }
  }

  // Insert PENDING_EMAIL_CONFIRMATIONS
  for (const row of rawPendingEmailRows) {
    // ID(0), USER_ID(1), URL_POSTFIX(2), CREATED(3)
    const userUuid = legacyUserIdToUuid.get(Number(row[1]));
    const urlPostfix = String(row[2] ?? '');
    const createdAt = parseLegacyTimestamp(row[3]);
    if (userUuid && urlPostfix) {
      await db.insert(pendingConfirmations).values({
        userId: userUuid,
        urlPostfix,
        ...(createdAt ? { createdAt } : {}),
      });
      report.pendingConfirmationsMigrated++;
    }
  }

  // Insert LOST_PASSWORD
  for (const row of rawLostPasswordRows) {
    // ID(0), USER_ID(1), URL_POSTFIX(2), CREATED(3)
    const userUuid = legacyUserIdToUuid.get(Number(row[1]));
    const urlPostfix = String(row[2] ?? '');
    const createdAt = parseLegacyTimestamp(row[3]);
    if (userUuid && urlPostfix) {
      await db.insert(lostPasswords).values({
        userId: userUuid,
        urlPostfix,
        ...(createdAt ? { createdAt } : {}),
      });
      report.lostPasswordsMigrated++;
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
