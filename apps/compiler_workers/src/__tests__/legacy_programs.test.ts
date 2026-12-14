import * as fs from 'node:fs';
import * as path from 'node:path';
import type { NepoExpr, NepoProgram } from '@edulab/core-ast';
import {
  generateCppSource,
  generateTargetSourceCode,
  migrateLegacyXml,
  parseBlocklyWorkspaceToAst,
} from '@edulab/core-ast';
import { getRequiredPlatformManifest } from '@edulab/platforms';
import { describe, expect, it } from 'vitest';
import { compileCalliopeCpp } from '../calliope_cpp.js';
import { TEST_COMPILER } from './test_compiler.js';

const FIXTURES = path.resolve(
  import.meta.dirname,
  '../../../../packages/core_ast/src/__tests__/fixtures/legacy_programs/calliope',
);
const PROGRAMS = ['robot', 'common'].flatMap((folder) =>
  fs.readdirSync(path.join(FIXTURES, folder)).map((file) => path.join(folder, file)),
);

/** Programs with radio blocks, which the Bluetooth board doesn't support. */
const RADIO_PROGRAMS = ['robot/messages.xml', 'robot/radio_rx.xml', 'robot/radio_tx.xml'];

const TIMEOUT_MS = 60_000;

describe.skipIf(!TEST_COMPILER)('C++ code compiled with the Arm toolchain', () => {
  describe.each(['calliope2016', 'calliope2017', 'calliope2017NoBlue'] as const)('%s', (robot) => {
    const programs = PROGRAMS.filter(
      (file) => robot !== 'calliope2017' || !RADIO_PROGRAMS.includes(file),
    );
    it.concurrent.each(programs)(
      '%s',
      async (file) => {
        const manifest = getRequiredPlatformManifest(robot);
        const xml = fs.readFileSync(path.join(FIXTURES, file), 'utf8');
        const { programWorkspace, configuration, neuralNetwork } = migrateLegacyXml(xml, robot);
        const program = parseBlocklyWorkspaceToAst(programWorkspace, robot, neuralNetwork);
        // The common programs have no configuration of their own.
        const config =
          Object.keys(configuration.components).length > 0
            ? configuration
            : manifest.presetConfigurations[0].configuration;
        const source = generateTargetSourceCode(program, config, manifest);
        const result = await compileCalliopeCpp(robot, source);
        expect(result.success, result.compilerOutput).toBe(true);
      },
      TIMEOUT_MS,
    );
  });

  it(
    'lists that are no variables, animations and reset timers',
    async () => {
      const meta = { blockId: 'b', blockType: 'test' };
      const num = (value: number): NepoExpr => ({ kind: 'NumConst', meta, value });
      const list: NepoExpr = {
        kind: 'ListCreateExpr',
        meta,
        itemType: 'NUMBER',
        items: [num(1), num(2)],
      };
      const image: NepoExpr = {
        kind: 'ImageConst',
        meta,
        grid: Array.from({ length: 5 }, () => [0, 9, 0, 9, 0]),
      };
      const program: NepoProgram = {
        robot: 'calliope2017NoBlue',
        startMeta: meta,
        globalVariables: [
          { meta, name: 'x', varType: 'NUMBER', value: num(0) },
          { meta, name: 'l', varType: 'ARRAY_NUMBER', value: list },
        ],
        methods: [
          {
            meta,
            name: 'f',
            parameters: [{ name: 'p', paramType: 'ARRAY_NUMBER' }],
            returnType: 'ARRAY_NUMBER',
            statements: [],
            returnExpr: { kind: 'VarRef', meta, name: 'p' },
          },
        ],
        mainStatements: [
          {
            kind: 'AssignStmt',
            meta,
            varName: 'x',
            expr: { kind: 'MathOnListExpr', meta, op: 'SUM', list },
          },
          {
            kind: 'AssignStmt',
            meta,
            varName: 'x',
            expr: {
              kind: 'ListLengthExpr',
              meta,
              list: {
                kind: 'MethodCallExpr',
                meta,
                name: 'f',
                args: [list],
                returnType: 'ARRAY_NUMBER',
              },
            },
          },
          ...[1, 2].map(() => ({
            kind: 'DisplayImageActionStmt' as const,
            meta,
            mode: 'ANIMATION' as const,
            image: {
              kind: 'ListCreateExpr' as const,
              meta,
              itemType: 'IMAGE' as const,
              items: [image, image],
            },
          })),
          { kind: 'SensorResetStmt', meta, sensorType: 'TIMER', port: '1' },
          {
            kind: 'SerialWriteActionStmt',
            meta,
            value: { kind: 'SensorExpr', meta, sensorType: 'TIMER', mode: 'VALUE', port: '1' },
          },
        ],
      };
      const { codegen } = getRequiredPlatformManifest('calliope2017NoBlue');
      const source = generateCppSource(
        program,
        { robot: 'calliope2017NoBlue', components: {} },
        codegen,
      );
      const result = await compileCalliopeCpp('calliope2017NoBlue', source);
      expect(result.success, result.compilerOutput).toBe(true);
    },
    TIMEOUT_MS,
  );
});
