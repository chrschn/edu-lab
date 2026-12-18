import { isPredefinedImageName, parsePixelFieldName, predefinedImageGrid } from '@edulab/platforms';
import type { BinaryOp, NepoExpr, NepoStmt } from '../../ast/nodes.js';
import type { BlockParser } from '../block_state.js';
import {
  defaultBoolConst,
  defaultNumConst,
  defaultStringConst,
  getEnumField,
  getFieldString,
  getInputBlock,
  listItemBlocks,
  normalizeDataType,
  optionalInput,
} from '../block_state.js';

const MATH_SINGLE_FUNCS = [
  'ROOT',
  'ABS',
  'SIN',
  'COS',
  'TAN',
  'ASIN',
  'ACOS',
  'ATAN',
  'EXP',
  'LN',
  'LOG10',
  'ROUND',
  'ROUNDUP',
  'ROUNDDOWN',
  'SQUARE',
  'POW10',
] as const;

const MATH_PROPS = [
  'EVEN',
  'ODD',
  'PRIME',
  'WHOLE',
  'POSITIVE',
  'NEGATIVE',
  'DIVISIBLE_BY',
] as const;

const MATH_ON_LIST_OPS = ['SUM', 'MIN', 'MAX', 'AVERAGE', 'MEDIAN', 'STD_DEV', 'RANDOM'] as const;

/** Parsers of the numbers, logic, text, colours, images and variables blocks that are values. */
export const VALUES_EXPRESSIONS: ReadonlyArray<BlockParser<NepoExpr>> = [
  {
    types: ['math_number', 'robMath_number', 'math_integer'],
    parse: (block, meta) => {
      const num = Number(getFieldString(block, 'NUM', '0'));
      return { kind: 'NumConst', meta, value: Number.isFinite(num) ? num : 0 };
    },
  },
  {
    types: ['logic_boolean'],
    parse: (block, meta) => {
      const val = getFieldString(block, 'BOOL', 'TRUE').toUpperCase() === 'TRUE';
      return { kind: 'BoolConst', meta, value: val };
    },
  },
  {
    types: ['text'],
    parse: (block, meta) => {
      return { kind: 'StringConst', meta, value: getFieldString(block, 'TEXT', '') };
    },
  },
  {
    types: ['robColour_picker', 'mbedColour_picker', 'colour_picker'],
    parse: (block, meta) => {
      return { kind: 'ColorConst', meta, hexValue: getFieldString(block, 'COLOUR', '#ffffff') };
    },
  },
  {
    types: ['robColour_rgb', 'mbedColour_rgb'],
    parse: (block, meta, parse) => {
      return {
        kind: 'RgbColorExpr',
        meta,
        r: parse.expr(getInputBlock(block, 'RED')),
        g: parse.expr(getInputBlock(block, 'GREEN')),
        b: parse.expr(getInputBlock(block, 'BLUE')),
        a: getInputBlock(block, 'WHITE') ? parse.expr(getInputBlock(block, 'WHITE')) : undefined,
      };
    },
  },
  {
    types: ['mbedImage_get_image'],
    parse: (block, meta) => {
      const field = getFieldString(block, 'IMAGE', 'HEART').toUpperCase();
      // An unknown image, e.g. from edited XML, is the heart.
      const name = isPredefinedImageName(field) ? field : 'HEART';
      return { kind: 'ImageConst', meta, predefinedName: name, grid: predefinedImageGrid(name) };
    },
  },
  {
    types: ['mbedImage_image'],
    parse: (block, meta) => {
      // The number of pixels sets the size, which code generation and the simulation fit to the
      // robot's matrix.
      const pixels = Object.keys(block.fields ?? {}).flatMap((name) => {
        const position = parsePixelFieldName(name);
        return position ? [{ name, ...position }] : [];
      });
      const rows = Math.max(0, ...pixels.map((p) => p.row + 1));
      const columns = Math.max(0, ...pixels.map((p) => p.column + 1));
      const grid = Array.from({ length: rows }, () => new Array<number>(columns).fill(0));
      for (const { name, column, row } of pixels) {
        const cell = getFieldString(block, name, '');
        grid[row][column] = cell === '#' ? 9 : Number(cell) || 0;
      }
      return { kind: 'ImageConst', meta, grid };
    },
  },
  {
    types: ['mbedImage_invert'],
    parse: (block, meta, parse) => {
      return { kind: 'ImageInvertExpr', meta, image: parse.expr(getInputBlock(block, 'VAR')) };
    },
  },
  {
    types: ['mbedImage_shift'],
    parse: (block, meta, parse) => {
      return {
        kind: 'ImageShiftExpr',
        meta,
        direction: getEnumField(block, 'OP', ['UP', 'DOWN', 'LEFT', 'RIGHT'] as const, 'UP', true),
        image: parse.expr(getInputBlock(block, 'A')),
        count: parse.expr(getInputBlock(block, 'B') ?? defaultNumConst(1)),
      };
    },
  },
  {
    types: ['logic_null'],
    parse: (_block, meta) => {
      return { kind: 'NullConst', meta };
    },
  },
  {
    types: ['math_constant'],
    parse: (block, meta) => {
      const constant = getEnumField(
        block,
        'CONSTANT',
        ['PI', 'E', 'GOLDEN_RATIO', 'SQRT2', 'SQRT1_2', 'INFINITY'] as const,
        'PI',
      );
      return { kind: 'MathConst', meta, constant };
    },
  },
  {
    types: ['variables_get'],
    parse: (block, meta) => {
      return { kind: 'VarRef', meta, name: getFieldString(block, 'VAR') };
    },
  },
  {
    types: ['math_arithmetic', 'logic_compare', 'logic_operation'],
    parse: (block, meta, parse) => {
      const rawOp = getFieldString(block, 'OP', 'ADD').toUpperCase();
      const opMap: Record<string, BinaryOp> = {
        ADD: 'ADD',
        MINUS: 'MINUS',
        MULTIPLY: 'MULTIPLY',
        DIVIDE: 'DIVIDE',
        POWER: 'POWER',
        EQ: 'EQ',
        NEQ: 'NEQ',
        LT: 'LT',
        LTE: 'LTE',
        GT: 'GT',
        GTE: 'GTE',
        AND: 'AND',
        OR: 'OR',
      };
      return {
        kind: 'BinaryExpr',
        meta,
        op: opMap[rawOp] ?? 'ADD',
        left: parse.expr(getInputBlock(block, 'A')),
        right: parse.expr(getInputBlock(block, 'B')),
      };
    },
  },
  {
    types: ['math_modulo'],
    parse: (block, meta, parse) => {
      return {
        kind: 'BinaryExpr',
        meta,
        op: 'MOD',
        left: parse.expr(getInputBlock(block, 'DIVIDEND')),
        right: parse.expr(getInputBlock(block, 'DIVISOR')),
      };
    },
  },
  {
    types: ['logic_negate'],
    parse: (block, meta, parse) => {
      return {
        kind: 'UnaryExpr',
        meta,
        op: 'NOT',
        expr: parse.expr(getInputBlock(block, 'BOOL') ?? defaultBoolConst(true)),
      };
    },
  },
  {
    types: ['logic_ternary'],
    parse: (block, meta, parse) => {
      return {
        kind: 'TernaryExpr',
        meta,
        condition: parse.expr(getInputBlock(block, 'IF') ?? defaultBoolConst(true)),
        thenExpr: parse.expr(getInputBlock(block, 'THEN')),
        elseExpr: parse.expr(getInputBlock(block, 'ELSE')),
      };
    },
  },
  {
    types: ['math_single', 'math_trig', 'math_round'],
    parse: (block, meta, parse) => {
      const rawOp = getFieldString(block, 'OP', 'ABS').toUpperCase();
      if (rawOp === 'NEG') {
        return {
          kind: 'UnaryExpr',
          meta,
          op: 'NEG',
          expr: parse.expr(getInputBlock(block, 'NUM')),
        };
      }
      return {
        kind: 'MathSingleExpr',
        meta,
        func: getEnumField(block, 'OP', MATH_SINGLE_FUNCS, 'ABS', true),
        arg: parse.expr(getInputBlock(block, 'NUM')),
      };
    },
  },
  {
    types: ['math_number_property'],
    parse: (block, meta, parse) => {
      const prop = getEnumField(block, 'PROPERTY', MATH_PROPS, 'EVEN', true);
      return {
        kind: 'MathPropExpr',
        meta,
        prop,
        arg1: parse.expr(getInputBlock(block, 'NUMBER_TO_CHECK')),
        // Only "divisible by" has the divisor input.
        arg2: optionalInput(block, 'DIVISOR', prop === 'DIVISIBLE_BY', parse),
      };
    },
  },
  {
    types: ['math_constrain'],
    parse: (block, meta, parse) => {
      return {
        kind: 'MathConstrainExpr',
        meta,
        value: parse.expr(getInputBlock(block, 'VALUE')),
        low: parse.expr(getInputBlock(block, 'LOW')),
        high: parse.expr(getInputBlock(block, 'HIGH')),
      };
    },
  },
  {
    types: ['math_random_int'],
    parse: (block, meta, parse) => {
      return {
        kind: 'MathRandomIntExpr',
        meta,
        from: parse.expr(getInputBlock(block, 'FROM')),
        to: parse.expr(getInputBlock(block, 'TO')),
      };
    },
  },
  {
    types: ['math_random_float'],
    parse: (_block, meta) => {
      return { kind: 'MathRandomFloatExpr', meta };
    },
  },
  {
    types: ['math_cast_toString', 'math_cast_toChar'],
    parse: (block, meta, parse) => {
      return {
        kind: 'NumberCastExpr',
        meta,
        to: block.type === 'math_cast_toChar' ? 'CHAR' : 'STRING',
        value: parse.expr(getInputBlock(block, 'VALUE')),
      };
    },
  },
  {
    types: ['text_cast_string_toNumber'],
    parse: (block, meta, parse) => {
      return { kind: 'TextToNumberExpr', meta, value: parse.expr(getInputBlock(block, 'VALUE')) };
    },
  },
  {
    types: ['text_cast_char_toNumber'],
    parse: (block, meta, parse) => {
      return {
        kind: 'CharCodeExpr',
        meta,
        text: parse.expr(getInputBlock(block, 'VALUE')),
        index: parse.expr(getInputBlock(block, 'AT')),
      };
    },
  },
  {
    types: ['math_on_list'],
    parse: (block, meta, parse) => {
      return {
        kind: 'MathOnListExpr',
        meta,
        op: getEnumField(block, 'OP', MATH_ON_LIST_OPS, 'SUM', true),
        list: parse.expr(getInputBlock(block, 'LIST')),
      };
    },
  },
  {
    types: ['robText_join', 'text_join'],
    parse: (block, meta, parse) => {
      const items = listItemBlocks(block).map((item) => parse.expr(item ?? defaultStringConst('')));
      return { kind: 'TextJoinExpr', meta, items };
    },
  },
];

/** Parsers of the numbers, logic, text, colours, images and variables blocks that are statements. */
export const VALUES_STATEMENTS: ReadonlyArray<BlockParser<NepoStmt | null>> = [
  // A comment for the reader of the program, which generates no code.
  { types: ['text_comment'], parse: () => null },
  {
    types: ['variables_set'],
    parse: (block, meta, parse) => {
      return {
        kind: 'AssignStmt',
        meta,
        varName: getFieldString(block, 'VAR'),
        expr: parse.expr(getInputBlock(block, 'VALUE')),
      };
    },
  },
  {
    types: ['robLocalVariables_declare'],
    parse: (block, meta, parse) => {
      return {
        kind: 'VarDeclarationStmt',
        meta,
        name: getFieldString(block, 'VAR', 'item'),
        varType: normalizeDataType(getFieldString(block, 'TYPE', 'NUMBER')),
        value: parse.expr(getInputBlock(block, 'VALUE')),
      };
    },
  },
  {
    types: ['math_change'],
    parse: (block, meta, parse) => {
      return {
        kind: 'MathChangeStmt',
        meta,
        varName: getFieldString(block, 'VAR'),
        delta: parse.expr(getInputBlock(block, 'DELTA') ?? defaultNumConst(1)),
      };
    },
  },
  {
    types: ['robText_append'],
    parse: (block, meta, parse) => {
      return {
        kind: 'TextAppendStmt',
        meta,
        varName: getFieldString(block, 'VAR'),
        text: parse.expr(getInputBlock(block, 'TEXT') ?? defaultStringConst('')),
      };
    },
  },
];
