import type { NepoExpr, NepoStmt } from '../../ast/nodes.js';
import type { BlocklyBlockState, BlockParser } from '../block_state.js';
import {
  getEnumField,
  getExtraStateString,
  getFieldString,
  getInputBlock,
  listItemBlocks,
  normalizeDataType,
  optionalInput,
} from '../block_state.js';

const LIST_POSITIONS = ['FROM_START', 'FROM_END', 'FIRST', 'LAST', 'RANDOM'] as const;
const SUBLIST_FROM = ['FROM_START', 'FROM_END', 'FIRST'] as const;
const SUBLIST_TO = ['FROM_START', 'FROM_END', 'LAST'] as const;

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
      const position = getEnumField(block, 'WHERE', LIST_POSITIONS, 'FROM_START');
      return {
        kind: 'ListGetIndexExpr',
        meta,
        op: getEnumField(block, 'MODE', ['GET', 'GET_REMOVE'] as const, 'GET'),
        position,
        list: parse.expr(getInputBlock(block, 'VALUE')),
        index: optionalInput(block, 'AT', isIndexed(position), parse),
      };
    },
  },
  {
    types: ['robLists_getSublist', 'lists_getSublist'],
    parse: (block, meta, parse) => {
      const from = getEnumField(block, 'WHERE1', SUBLIST_FROM, 'FROM_START');
      const to = getEnumField(block, 'WHERE2', SUBLIST_TO, 'FROM_START');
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
        position: getEnumField(block, 'END', ['FIRST', 'LAST'] as const, 'FIRST'),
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
      const op = getEnumField(block, 'MODE', ['SET', 'INSERT', 'REMOVE'] as const, 'SET');
      const position = getEnumField(block, 'WHERE', LIST_POSITIONS, 'FROM_START');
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
      const position = getEnumField(block, 'WHERE', LIST_POSITIONS, 'FROM_START');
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
