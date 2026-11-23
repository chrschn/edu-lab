import type { NepoExpr, NepoStmt } from '../../ast/nodes.js';
import type { BlocklyBlockState, BlockParser, ExprField, StmtField } from '../block_state.js';
import {
  getExtraStateString,
  getFieldString,
  getInputBlock,
  listItemBlocks,
  normalizeDataType,
  optionalInput,
} from '../block_state.js';

/** Element type of a list block without a type field: its legacy `list_type` mutation, if any. */
function listTypeOfState(block: BlocklyBlockState): string {
  return getExtraStateString(block, 'listType', getExtraStateString(block, 'list_type', 'NUMBER'));
}

/** Whether a position counts from the start or end, so its block has an index input. */
const isIndexed = (position: string) => position === 'FROM_START' || position === 'FROM_END';

/** Parsers of the lists blocks that are values. */
export const LISTS_EXPRESSIONS: ReadonlyArray<BlockParser<NepoExpr>> = [
  {
    types: ['robLists_create_with', 'lists_create_with'],
    parse: (block, meta, parse) => {
      const items = listItemBlocks(block).map((item) => parse.expr(item));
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
      const position = getFieldString(block, 'WHERE', 'FROM_START') as ExprField<
        'ListGetIndexExpr',
        'position'
      >;
      return {
        kind: 'ListGetIndexExpr',
        meta,
        op: getFieldString(block, 'MODE', 'GET') as 'GET' | 'GET_REMOVE',
        position,
        list: parse.expr(getInputBlock(block, 'VALUE')),
        index: optionalInput(block, 'AT', isIndexed(position), parse),
      };
    },
  },
  {
    types: ['robLists_getSublist', 'lists_getSublist'],
    parse: (block, meta, parse) => {
      const from = getFieldString(block, 'WHERE1', 'FROM_START') as ExprField<
        'ListGetSublistExpr',
        'from'
      >;
      const to = getFieldString(block, 'WHERE2', 'FROM_START') as ExprField<
        'ListGetSublistExpr',
        'to'
      >;
      return {
        kind: 'ListGetSublistExpr',
        meta,
        from,
        to,
        list: parse.expr(getInputBlock(block, 'LIST')),
        fromIndex: optionalInput(block, 'AT1', isIndexed(from), parse),
        toIndex: optionalInput(block, 'AT2', isIndexed(to), parse),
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
      const op = getFieldString(block, 'MODE', 'SET') as 'SET' | 'INSERT' | 'REMOVE';
      const position = getFieldString(block, 'WHERE', 'FROM_START') as StmtField<
        'ListSetIndexStmt',
        'position'
      >;
      return {
        kind: 'ListSetIndexStmt',
        meta,
        op,
        position,
        list: parse.expr(getInputBlock(block, 'LIST')),
        index: optionalInput(block, 'AT', isIndexed(position), parse),
        value: optionalInput(block, 'TO', op !== 'REMOVE', parse),
      };
    },
  },
  {
    // A get block is a statement only in its `REMOVE` mode.
    types: ['robLists_getIndex', 'lists_getIndex'],
    parse: (block, meta, parse) => {
      const position = getFieldString(block, 'WHERE', 'FROM_START') as StmtField<
        'ListSetIndexStmt',
        'position'
      >;
      return {
        kind: 'ListSetIndexStmt',
        meta,
        op: 'REMOVE',
        position,
        list: parse.expr(getInputBlock(block, 'VALUE')),
        index: optionalInput(block, 'AT', isIndexed(position), parse),
      };
    },
  },
];
