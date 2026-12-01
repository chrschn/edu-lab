import { describe, expect, it } from 'vitest';
import { getRequiredPlatformManifest } from '@edulab/platforms';
import type { BlocklyBlockState } from '../index.js';
import {
  blocksRobotRun,
  expressionType,
  parseBlocklyWorkspaceToAst,
  parseExprBlock,
  statementTypeMismatches,
  validateProgramAgainstConfiguration,
} from '../index.js';

const num = (id: string, value = 1): BlocklyBlockState => ({
  type: 'math_number',
  id,
  fields: { NUM: value },
});
const text = (id: string): BlocklyBlockState => ({ type: 'text', id, fields: { TEXT: 'a' } });
const get = (id: string, name: string): BlocklyBlockState => ({
  type: 'variables_get',
  id,
  fields: { VAR: name },
});

const setTo = (name: string, value: BlocklyBlockState): BlocklyBlockState => ({
  type: 'variables_set',
  id: `set_${name}_${value.id}`,
  fields: { VAR: name },
  inputs: { VALUE: { block: value } },
});

/** Global variables `n` (Number), `s` (String), `b` (Boolean) and `l` (list of numbers). */
const GLOBALS: Array<[name: string, type: string]> = [
  ['n', 'Number'],
  ['s', 'String'],
  ['b', 'Boolean'],
  ['l', 'Array_Number'],
];

/** A program with the globals, running `statements` in order. */
function program(statements: BlocklyBlockState[], functions: BlocklyBlockState[] = []) {
  const chain = (blocks: BlocklyBlockState[]): BlocklyBlockState | undefined => {
    const [first, ...rest] = blocks;
    if (!first) return undefined;
    const next = chain(rest);
    return next ? { ...first, next: { block: next } } : first;
  };
  const declarations = chain(
    GLOBALS.map(([name, type]) => ({
      type: 'robGlobalVariables_declare',
      id: `decl_${name}`,
      fields: { VAR: name, TYPE: type },
    })),
  );
  const firstStatement = chain(statements);
  return parseBlocklyWorkspaceToAst({
    blocks: {
      languageVersion: 0,
      blocks: [
        {
          type: 'robControls_start',
          id: 'start',
          extraState: { declare: true },
          inputs: declarations ? { ST: { block: declarations } } : {},
          ...(firstStatement ? { next: { block: firstStatement } } : {}),
        },
        ...functions,
      ],
    },
  });
}

/** The type diagnostics of a program, as `[code, blockId, expected, actual]`. */
function typeErrors(statements: BlocklyBlockState[], functions: BlocklyBlockState[] = []) {
  return validateProgramAgainstConfiguration(program(statements, functions), {
    robot: 'ev3lejosv1',
    components: {},
  })
    .diagnostics.filter((d) => d.code === 'TYPE_MISMATCH' || d.code === 'VARIABLE_TYPE_MISMATCH')
    .map((d) => [d.code, d.blockId, d.messageParams.expected, d.messageParams.actual]);
}

const type = (name: string) => `%{BKY_VARIABLES_TYPE_${name}}`;

describe('type checker', () => {
  it('accepts values of the expected types and empty inputs', () => {
    expect(
      typeErrors([
        { type: 'controls_repeat_ext', id: 'r', inputs: { TIMES: { block: get('g1', 'n') } } },
        {
          type: 'variables_set',
          id: 'set',
          fields: { VAR: 's' },
          inputs: { VALUE: { block: text('t') } },
        },
        { type: 'robControls_if', id: 'if', inputs: { IF0: { block: get('g2', 'b') } } },
        { type: 'robActions_motorDiff_on', id: 'drive' },
        setTo('s', {
          type: 'robText_join',
          id: 'join',
          extraState: { itemCount: 2 },
          inputs: { ADD0: { block: get('g3', 's') }, ADD1: { block: get('g4', 'n') } },
        }),
      ]),
    ).toEqual([]);
  });

  it('checks the inputs and results of type casts', () => {
    const cast = (blockType: string, id: string, value: BlocklyBlockState): BlocklyBlockState => ({
      type: blockType,
      id,
      inputs: { VALUE: { block: value } },
    });
    expect(
      typeErrors([
        setTo('s', cast('math_cast_toString', 'c1', get('g1', 'n'))),
        setTo('s', cast('math_cast_toChar', 'c2', get('g2', 'n'))),
        setTo('n', cast('text_cast_string_toNumber', 'c3', get('g3', 's'))),
        setTo('n', {
          type: 'text_cast_char_toNumber',
          id: 'c4',
          inputs: { VALUE: { block: get('g4', 's') }, AT: { block: get('g5', 'n') } },
        }),
        setTo('n', cast('math_cast_toString', 'c5', get('g6', 's'))),
      ]),
    ).toEqual([
      ['TYPE_MISMATCH', 'c5', type('NUMBER'), type('STRING')],
      ['TYPE_MISMATCH', 'g6', type('NUMBER'), type('STRING')],
    ]);
  });

  it('reports variables used where another type is expected', () => {
    expect(
      typeErrors([
        { type: 'controls_repeat_ext', id: 'r', inputs: { TIMES: { block: get('g1', 's') } } },
        {
          type: 'variables_set',
          id: 'set',
          fields: { VAR: 'n' },
          inputs: { VALUE: { block: get('g2', 'b') } },
        },
        { type: 'robControls_if', id: 'if', inputs: { IF0: { block: get('g3', 'n') } } },
        setTo('s', {
          type: 'robText_join',
          id: 'join',
          extraState: { itemCount: 1 },
          inputs: { ADD0: { block: get('g4', 'l') } },
        }),
      ]),
    ).toEqual([
      ['TYPE_MISMATCH', 'g1', type('NUMBER'), type('STRING')],
      ['TYPE_MISMATCH', 'g2', type('NUMBER'), type('BOOLEAN')],
      ['TYPE_MISMATCH', 'g3', type('BOOLEAN'), type('NUMBER')],
      ['TYPE_MISMATCH', 'g4', type('PRIM'), type('ARRAY_NUMBER')],
    ]);
  });

  it('compares values of the same type and follows the element type of lists', () => {
    const compare = (id: string, a: BlocklyBlockState, b: BlocklyBlockState) => ({
      type: 'robControls_if',
      id: `if_${id}`,
      inputs: {
        IF0: {
          block: {
            type: 'logic_compare',
            id,
            fields: { OP: 'EQ' },
            inputs: { A: { block: a }, B: { block: b } },
          },
        },
      },
    });
    const item = {
      type: 'robLists_getIndex',
      id: 'item',
      fields: { MODE: 'GET', WHERE: 'FROM_START' },
      inputs: { VALUE: { block: get('g3', 'l') }, AT: { block: num('i', 0) } },
    };
    expect(
      typeErrors([
        compare('same', get('g1', 'n'), num('one')),
        compare('mixed', get('g2', 's'), num('two')),
        {
          type: 'variables_set',
          id: 'set',
          fields: { VAR: 's' },
          inputs: { VALUE: { block: item } },
        },
      ]),
    ).toEqual([
      ['TYPE_MISMATCH', 'two', type('STRING'), type('NUMBER')],
      ['TYPE_MISMATCH', 'item', type('STRING'), type('NUMBER')],
    ]);
  });

  it('checks calls, returned values and variables named in fields', () => {
    const def: BlocklyBlockState = {
      type: 'robProcedures_defreturn',
      id: 'def',
      fields: { NAME: 'half', TYPE: 'Number' },
      extraState: { declare: true },
      inputs: {
        ST: {
          block: {
            type: 'robLocalVariables_declare',
            id: 'p',
            fields: { VAR: 'x', TYPE: 'Number' },
          },
        },
        RETURN: { block: get('ret', 's') },
      },
    };
    const call: BlocklyBlockState = {
      type: 'robProcedures_callreturn',
      id: 'call',
      extraState: { name: 'half', args: [{ name: 'x', type: 'Number' }], output_type: 'Number' },
      inputs: { ARG0: { block: text('arg') } },
    };
    expect(
      typeErrors(
        [
          {
            type: 'variables_set',
            id: 'set',
            fields: { VAR: 'b' },
            inputs: { VALUE: { block: call } },
          },
          { type: 'math_change', id: 'change', fields: { VAR: 's' } },
          { type: 'robText_append', id: 'append', fields: { VAR: 'n' } },
        ],
        [def],
      ),
    ).toEqual([
      ['TYPE_MISMATCH', 'ret', type('NUMBER'), type('STRING')],
      ['TYPE_MISMATCH', 'call', type('BOOLEAN'), type('NUMBER')],
      ['TYPE_MISMATCH', 'arg', type('NUMBER'), type('STRING')],
      ['VARIABLE_TYPE_MISMATCH', 'change', type('NUMBER'), type('STRING')],
      ['VARIABLE_TYPE_MISMATCH', 'append', type('STRING'), type('NUMBER')],
    ]);
  });

  it('types loop variables and checks the list of a for-each loop', () => {
    expect(
      typeErrors([
        {
          type: 'robControls_forEach',
          id: 'each',
          fields: { TYPE: 'STRING', VAR: 'word' },
          inputs: {
            LIST: { block: get('list', 'l') },
            DO: {
              block: {
                type: 'variables_set',
                id: 'set',
                fields: { VAR: 's' },
                inputs: { VALUE: { block: get('w', 'word') } },
              },
            },
          },
        },
      ]),
    ).toEqual([['TYPE_MISMATCH', 'list', type('ARRAY_STRING'), type('ARRAY_NUMBER')]]);
  });

  it('reports a mismatch as an error that blocks running', () => {
    const { diagnostics } = validateProgramAgainstConfiguration(
      program([{ type: 'robControls_if', id: 'if', inputs: { IF0: { block: get('g', 'n') } } }]),
      { robot: 'ev3lejosv1', components: {} },
    );
    // The global variables of the test program have no values.
    const errors = diagnostics.filter((d) => blocksRobotRun(d) && d.code !== 'MISSING_INPUT');
    expect(errors.map((d) => d.code)).toEqual(['TYPE_MISMATCH']);
  });

  it('checks a single statement in a given scope', () => {
    const [stmt] = program([
      { type: 'controls_repeat_ext', id: 'r', inputs: { TIMES: { block: get('g', 'x') } } },
    ]).mainStatements;
    const scope = (type: 'NUMBER' | 'STRING') => ({
      variables: new Map([['x', type]]),
      methods: new Map(),
    });
    expect(statementTypeMismatches(stmt, scope('NUMBER'))).toEqual([]);
    expect(statementTypeMismatches(stmt, scope('STRING'))).toEqual([
      { blockId: 'g', expected: 'NUMBER', actual: 'STRING' },
    ]);
  });

  it('infers the type of an expression from the scope', () => {
    const scope = { variables: new Map([['x', 'ARRAY_STRING' as const]]), methods: new Map() };
    const getIndex: BlocklyBlockState = {
      type: 'lists_getIndex',
      id: 'gi',
      fields: { MODE: 'GET', WHERE: 'FROM_START' },
      inputs: { VALUE: { block: get('g', 'x') }, AT: { block: num('n') } },
    };
    expect(expressionType(parseExprBlock(get('g', 'x')), scope)).toBe('ARRAY_STRING');
    expect(expressionType(parseExprBlock(getIndex), scope)).toBe('STRING');
    expect(expressionType(parseExprBlock(get('g', 'y')), scope)).toBe('ANY');
  });
});

describe('line followers', () => {
  const lineIsTrue: BlocklyBlockState = {
    type: 'logic_compare',
    id: 'compare',
    fields: { OP: 'EQ' },
    inputs: {
      A: {
        block: {
          type: 'robSensors_infrared_getSample',
          id: 'line',
          fields: { MODE: 'LINE', SENSORPORT: '2', SLOT: '1' },
        },
      },
      B: { block: { type: 'logic_boolean', id: 'true', fields: { BOOL: 'TRUE' } } },
    },
  };
  const mismatches = (robot: 'mbot' | 'thymio') =>
    validateProgramAgainstConfiguration(
      program([{ type: 'robControls_if', id: 'if', inputs: { IF0: { block: lineIsTrue } } }]),
      { robot, components: {} },
      getRequiredPlatformManifest(robot),
    )
      .diagnostics.filter((d) => d.code === 'TYPE_MISMATCH')
      .map((d) => d.blockId);

  it('see a line or not on a side of a two-sided one, else read a number', () => {
    expect(mismatches('mbot')).toEqual([]);
    expect(mismatches('thymio')).toEqual(['true']);
  });
});

describe('serial print', () => {
  it('prints colours besides numbers, truth values and texts', () => {
    const print = (value: BlocklyBlockState): BlocklyBlockState => ({
      type: 'robActions_serial_print',
      id: 'print',
      inputs: { OUT: { block: value } },
    });
    expect(
      typeErrors([
        print({ type: 'robColour_picker', id: 'c', fields: { COLOUR: '#cc0000' } }),
        print(text('t')),
      ]),
    ).toEqual([]);
  });
});
