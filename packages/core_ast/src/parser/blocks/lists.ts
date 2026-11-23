import type { NepoExpr, NepoStmt } from '../../ast/nodes.js';
import type { BlocklyBlockState, BlockParser, ExprField, StmtField } from '../block_state.js';
import {
  getExtraStateString,
  getFieldString,
  getInputBlock,
  normalizeDataType,
} from '../block_state.js';

/** Element type of a list block without a type field: its legacy `list_type` mutation, if any. */
function listTypeOfState(block: BlocklyBlockState): string {
  return getExtraStateString(block, 'listType', getExtraStateString(block, 'list_type', 'NUMBER'));
}

/** Parsers of the lists blocks that are values. */
export const LISTS_EXPRESSIONS: ReadonlyArray<BlockParser<NepoExpr>> = [
  {
    types: ['robLists_create_with', 'lists_create_with'],
    parse: (block, meta, parse) => {
      const items: NepoExpr[] = [];
      const itemCount = Number(block.extraState?.itemCount ?? 3);
      for (let i = 0; i < Math.max(itemCount, 12); i++) {
        const sub = getInputBlock(block, `ADD${i}`);
        if (sub) {
          items.push(parse.expr(sub));
        }
      }
      const listType = normalizeDataType(
        getFieldString(block, 'LIST_TYPE', listTypeOfState(block)),
      );
      return { kind: 'ListCreateExpr', meta, itemType: listType, items };
    },
  },
  {
    types: ['robLists_repeat', 'lists_repeat'],
    parse: (block, meta, parse) => {
      return {
        kind: 'ListRepeatExpr',
        meta,
        itemType: normalizeDataType(getFieldString(block, 'LIST_TYPE', listTypeOfState(block))),
        item: parse.expr(getInputBlock(block, 'ITEM')),
        count: parse.expr(getInputBlock(block, 'NUM')),
      };
    },
  },
  {
    types: ['robLists_length', 'lists_length'],
    parse: (block, meta, parse) => {
      return {
        kind: 'ListLengthExpr',
        meta,
        list: parse.expr(getInputBlock(block, 'VALUE')),
      };
    },
  },
  {
    types: ['robLists_isEmpty', 'lists_isEmpty'],
    parse: (block, meta, parse) => {
      return {
        kind: 'ListIsEmptyExpr',
        meta,
        list: parse.expr(getInputBlock(block, 'VALUE')),
      };
    },
  },
  {
    types: ['robLists_getIndex', 'lists_getIndex'],
    parse: (block, meta, parse) => {
      return {
        kind: 'ListGetIndexExpr',
        meta,
        op: getFieldString(block, 'MODE', 'GET') as 'GET' | 'GET_REMOVE',
        position: getFieldString(block, 'WHERE', 'FROM_START') as ExprField<
          'ListGetIndexExpr',
          'position'
        >,
        list: parse.expr(getInputBlock(block, 'VALUE')),
        index: getInputBlock(block, 'AT') ? parse.expr(getInputBlock(block, 'AT')) : undefined,
      };
    },
  },
  {
    types: ['robLists_getSublist', 'lists_getSublist'],
    parse: (block, meta, parse) => {
      const fromIndex = getInputBlock(block, 'AT1');
      const toIndex = getInputBlock(block, 'AT2');
      return {
        kind: 'ListGetSublistExpr',
        meta,
        from: getFieldString(block, 'WHERE1', 'FROM_START') as ExprField<
          'ListGetSublistExpr',
          'from'
        >,
        to: getFieldString(block, 'WHERE2', 'FROM_START') as ExprField<'ListGetSublistExpr', 'to'>,
        list: parse.expr(getInputBlock(block, 'LIST')),
        fromIndex: fromIndex ? parse.expr(fromIndex) : undefined,
        toIndex: toIndex ? parse.expr(toIndex) : undefined,
      };
    },
  },
  {
    types: ['robLists_indexOf', 'lists_indexOf'],
    parse: (block, meta, parse) => {
      return {
        kind: 'ListIndexOfExpr',
        meta,
        position: getFieldString(block, 'END', 'FIRST') as 'FIRST' | 'LAST',
        list: parse.expr(getInputBlock(block, 'VALUE')),
        item: parse.expr(getInputBlock(block, 'FIND')),
      };
    },
  },
];

/** Parsers of the lists blocks that are statements. */
export const LISTS_STATEMENTS: ReadonlyArray<BlockParser<NepoStmt>> = [
  {
    types: ['robLists_setIndex', 'lists_setIndex'],
    parse: (block, meta, parse) => {
      return {
        kind: 'ListSetIndexStmt',
        meta,
        op: getFieldString(block, 'MODE', 'SET') as 'SET' | 'INSERT' | 'REMOVE',
        position: getFieldString(block, 'WHERE', 'FROM_START') as StmtField<
          'ListSetIndexStmt',
          'position'
        >,
        list: parse.expr(getInputBlock(block, 'LIST')),
        index: getInputBlock(block, 'AT') ? parse.expr(getInputBlock(block, 'AT')) : undefined,
        value: getInputBlock(block, 'TO') ? parse.expr(getInputBlock(block, 'TO')) : undefined,
      };
    },
  },
  {
    // A get block is a statement only in its `REMOVE` mode.
    types: ['robLists_getIndex', 'lists_getIndex'],
    parse: (block, meta, parse) => {
      return {
        kind: 'ListSetIndexStmt',
        meta,
        op: 'REMOVE',
        position: getFieldString(block, 'WHERE', 'FROM_START') as StmtField<
          'ListSetIndexStmt',
          'position'
        >,
        list: parse.expr(getInputBlock(block, 'VALUE')),
        index: getInputBlock(block, 'AT') ? parse.expr(getInputBlock(block, 'AT')) : undefined,
      };
    },
  },
];
