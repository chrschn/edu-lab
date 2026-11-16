import type { NepoExpr, NepoStmt } from '../../ast/nodes.js';
import type { BlockParser } from '../block_state.js';
import {
  defaultBoolConst,
  defaultNumConst,
  getFieldString,
  getInputBlock,
  normalizeDataType,
} from '../block_state.js';

/** Parsers of the control flow blocks that are statements. */
export const CONTROL_STATEMENTS: ReadonlyArray<BlockParser<NepoStmt>> = [
  {
    types: ['robControls_if', 'robControls_ifElse', 'controls_if'],
    parse: (block, meta, parse) => {
      const branches: Array<{ condition: NepoExpr; statements: NepoStmt[] }> = [];
      const elseIfCount = Number(block.extraState?.elseIfCount ?? 0);
      for (let i = 0; i <= Math.max(elseIfCount, 8); i++) {
        const condBlock = getInputBlock(block, `IF${i}`);
        const doBlock = getInputBlock(block, `DO${i}`);
        if (condBlock || doBlock || i === 0) {
          if (i > 0 && !condBlock && !doBlock) {
            continue;
          }
          branches.push({
            condition: parse.expr(condBlock ?? defaultBoolConst(true)),
            statements: parse.statements(doBlock),
          });
        }
      }
      const elseBlock = getInputBlock(block, 'ELSE');
      return {
        kind: 'IfStmt',
        meta,
        branches,
        elseStatements: parse.statements(elseBlock),
      };
    },
  },
  {
    types: ['robControls_loopForever', 'robControls_loopForever_ardu'],
    parse: (block, meta, parse) => {
      return {
        kind: 'RepeatStmt',
        meta,
        mode: 'FOREVER',
        statements: parse.statements(getInputBlock(block, 'DO')),
      };
    },
  },
  {
    types: ['controls_repeat_ext', 'robControls_repeat_ext'],
    parse: (block, meta, parse) => {
      return {
        kind: 'RepeatStmt',
        meta,
        mode: 'TIMES',
        times: parse.expr(getInputBlock(block, 'TIMES')),
        statements: parse.statements(getInputBlock(block, 'DO')),
      };
    },
  },
  {
    types: ['controls_whileUntil', 'robControls_whileUntil'],
    parse: (block, meta, parse) => {
      const mode =
        getFieldString(block, 'MODE', 'WHILE').toUpperCase() === 'UNTIL' ? 'UNTIL' : 'WHILE';
      return {
        kind: 'RepeatStmt',
        meta,
        mode,
        condition: parse.expr(getInputBlock(block, 'BOOL') ?? defaultBoolConst(true)),
        statements: parse.statements(getInputBlock(block, 'DO')),
      };
    },
  },
  {
    types: ['robControls_for', 'controls_for'],
    parse: (block, meta, parse) => {
      return {
        kind: 'RepeatStmt',
        meta,
        mode: 'FOR',
        varName: getFieldString(block, 'VAR', 'i'),
        varType: 'NUMBER',
        from: parse.expr(getInputBlock(block, 'FROM') ?? defaultNumConst(0)),
        to: parse.expr(getInputBlock(block, 'TO') ?? defaultNumConst(10)),
        step: parse.expr(getInputBlock(block, 'BY') ?? defaultNumConst(1)),
        statements: parse.statements(getInputBlock(block, 'DO')),
      };
    },
  },
  {
    types: ['robControls_forEach', 'controls_forEach'],
    parse: (block, meta, parse) => {
      return {
        kind: 'RepeatStmt',
        meta,
        mode: 'FOR_EACH',
        varName: getFieldString(block, 'VAR', 'item'),
        varType: normalizeDataType(getFieldString(block, 'TYPE', 'NUMBER')),
        listExpr: parse.expr(getInputBlock(block, 'LIST')),
        statements: parse.statements(getInputBlock(block, 'DO')),
      };
    },
  },
  {
    types: ['robControls_wait', 'robControls_wait_for'],
    parse: (block, meta, parse) => {
      const branches: Array<{ condition: NepoExpr; statements: NepoStmt[] }> = [];
      const waitCount = Number(block.extraState?.waitCount ?? 0);
      for (let i = 0; i <= Math.max(waitCount, 8); i++) {
        const condBlock = getInputBlock(block, `WAIT${i}`);
        const doBlock = getInputBlock(block, `DO${i}`);
        if (condBlock || doBlock || i === 0) {
          if (i > 0 && !condBlock && !doBlock) {
            continue;
          }
          branches.push({
            condition: parse.expr(condBlock ?? defaultBoolConst(true)),
            statements: parse.statements(doBlock),
          });
        }
      }
      return { kind: 'WaitStmt', meta, branches };
    },
  },
  {
    types: ['robControls_wait_time'],
    parse: (block, meta, parse) => {
      return {
        kind: 'WaitTimeStmt',
        meta,
        durationMs: parse.expr(getInputBlock(block, 'WAIT') ?? defaultNumConst(500)),
      };
    },
  },
  {
    types: ['controls_flow_statements'],
    parse: (block, meta) => {
      const mode =
        getFieldString(block, 'FLOW', 'BREAK').toUpperCase() === 'CONTINUE' ? 'CONTINUE' : 'BREAK';
      return { kind: 'FlowControlStmt', meta, mode };
    },
  },
];
