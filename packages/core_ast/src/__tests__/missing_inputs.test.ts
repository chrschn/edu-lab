import { describe, expect, it } from 'vitest';
import type { BlocklyBlockState } from '../index.js';
import {
  blocksRobotRun,
  blocksSimulationRun,
  parseBlocklyWorkspaceToAst,
  validateProgramAgainstConfiguration,
} from '../index.js';

const num = (id: string): BlocklyBlockState => ({ type: 'math_number', id, fields: { NUM: 1 } });
const bool = (id: string): BlocklyBlockState => ({
  type: 'logic_boolean',
  id,
  fields: { BOOL: 'TRUE' },
});

/** The diagnostics of a program of the top-level blocks, the first of them the start block. */
function diagnosticsOf(...blocks: BlocklyBlockState[]) {
  const ast = parseBlocklyWorkspaceToAst({ blocks: { languageVersion: 0, blocks } });
  return validateProgramAgainstConfiguration(ast, { robot: 'ev3lejosv1', components: {} })
    .diagnostics;
}

/** The blocks reported for an empty input in a program of the statement after the start block. */
function missingIn(stmt: BlocklyBlockState): Array<string | undefined> {
  return diagnosticsOf({ type: 'robControls_start', id: 'start', next: { block: stmt } })
    .filter((d) => d.code === 'MISSING_INPUT')
    .map((d) => d.blockId);
}

/** A statement that waits for the value of `expr` milliseconds. */
const waitFor = (expr: BlocklyBlockState): BlocklyBlockState => ({
  type: 'robControls_wait_time',
  id: 'wait',
  inputs: { WAIT: { block: expr } },
});

describe('empty inputs', () => {
  it('are reported on their block as an error that blocks running', () => {
    const sum: BlocklyBlockState = {
      type: 'math_arithmetic',
      id: 'sum',
      fields: { OP: 'ADD' },
      inputs: { A: { block: num('a') } },
    };
    const diagnostics = diagnosticsOf({
      type: 'robControls_start',
      id: 'start',
      next: { block: waitFor(sum) },
    });
    expect(diagnostics.map((d) => [d.severity, d.code, d.blockId])).toEqual([
      ['error', 'MISSING_INPUT', 'sum'],
    ]);
    expect(diagnostics.every((d) => blocksRobotRun(d) && blocksSimulationRun(d))).toBe(true);
    expect(missingIn({ type: 'robControls_wait_time', id: 'wait' })).toEqual(['wait']);
  });

  it('count a disabled block in the input as missing', () => {
    const negated: BlocklyBlockState = {
      type: 'math_single',
      id: 'neg',
      fields: { OP: 'NEG' },
      inputs: { NUM: { block: { ...num('n'), enabled: false } } },
    };
    expect(missingIn(waitFor(negated))).toEqual(['neg']);
  });

  it('are found in the items of lists and texts, by their item count', () => {
    const join = (inputs: BlocklyBlockState['inputs']): BlocklyBlockState => ({
      type: 'robText_join',
      id: 'join',
      extraState: { itemCount: 2 },
      inputs,
    });
    const say = (text: BlocklyBlockState): BlocklyBlockState => ({
      type: 'robActions_display_text',
      id: 'show',
      inputs: { OUT: { block: text } },
    });
    const text: BlocklyBlockState = { type: 'text', id: 't', fields: { TEXT: 'a' } };
    expect(missingIn(say(join({ ADD1: { block: text } })))).toEqual(['join']);
    expect(missingIn(say(join({ ADD0: { block: text }, ADD1: { block: text } })))).toEqual([]);
    const list: BlocklyBlockState = {
      type: 'robLists_create_with',
      id: 'list',
      extraState: { itemCount: 3 },
      inputs: { ADD0: { block: num('a') }, ADD2: { block: num('c') } },
    };
    const length: BlocklyBlockState = {
      type: 'robLists_length',
      id: 'length',
      inputs: { VALUE: { block: list } },
    };
    expect(missingIn(waitFor(length))).toEqual(['list']);
  });

  it('are found in the conditions of all branches, by their branch count', () => {
    const ifBlock: BlocklyBlockState = {
      type: 'robControls_if',
      id: 'if',
      extraState: { elseIfCount: 2 },
      inputs: { IF0: { block: bool('c0') }, IF2: { block: bool('c2') } },
    };
    expect(missingIn(ifBlock)).toEqual(['if']);
    const waitBlock: BlocklyBlockState = {
      type: 'robControls_wait_for',
      id: 'waitUntil',
      extraState: { waitCount: 1 },
      inputs: { WAIT0: { block: bool('c0') } },
    };
    expect(missingIn(waitBlock)).toEqual(['waitUntil']);
    expect(missingIn({ ...waitBlock, extraState: undefined })).toEqual([]);
  });

  it('are not reported for inputs the block has only in other modes', () => {
    const getItem = (where: string): BlocklyBlockState => ({
      type: 'robLists_getIndex',
      id: 'get',
      fields: { MODE: 'GET', WHERE: where },
      inputs: { VALUE: { block: { type: 'variables_get', id: 'l', fields: { VAR: 'list' } } } },
    });
    expect(missingIn(waitFor(getItem('FIRST')))).toEqual([]);
    expect(missingIn(waitFor(getItem('FROM_START')))).toEqual(['get']);

    const drive = (type: string): BlocklyBlockState => ({
      type,
      id: 'drive',
      fields: { DIRECTION: 'FOREWARD' },
      inputs: { POWER: { block: num('p') } },
    });
    expect(missingIn(drive('robActions_motorDiff_on'))).toEqual([]);
    expect(missingIn(drive('robActions_motorDiff_on_for'))).toEqual(['drive']);

    const divisible = (prop: string): BlocklyBlockState => ({
      type: 'math_number_property',
      id: 'prop',
      fields: { PROPERTY: prop },
      inputs: { NUMBER_TO_CHECK: { block: num('n') } },
    });
    const ifProp = (prop: string): BlocklyBlockState => ({
      type: 'robControls_if',
      id: 'if',
      inputs: { IF0: { block: divisible(prop) } },
    });
    expect(missingIn(ifProp('EVEN'))).toEqual([]);
    expect(missingIn(ifProp('DIVISIBLE_BY'))).toEqual(['prop']);
  });

  it('are found in function calls, returns, and global variables', () => {
    const start: BlocklyBlockState = {
      type: 'robControls_start',
      id: 'start',
      inputs: {
        ST: {
          block: {
            type: 'robGlobalVariables_declare',
            id: 'global',
            fields: { VAR: 'n', TYPE: 'Number' },
          },
        },
      },
      next: {
        block: {
          type: 'robProcedures_callnoreturn',
          id: 'call',
          extraState: { name: 'f', args: [{ name: 'x', type: 'Number' }] },
        },
      },
    };
    const withoutValue: BlocklyBlockState = {
      type: 'robProcedures_defnoreturn',
      id: 'f',
      fields: { NAME: 'f' },
      inputs: {
        ST: { block: { type: 'robLocalVariables_declare', id: 'x', fields: { VAR: 'x' } } },
        STACK: {
          block: {
            type: 'robProcedures_ifreturn',
            id: 'ifReturn',
            extraState: { value: 0 },
            inputs: { CONDITION: { block: bool('c') } },
          },
        },
      },
    };
    const withValue: BlocklyBlockState = {
      type: 'robProcedures_defreturn',
      id: 'g',
      fields: { NAME: 'g', TYPE: 'Number' },
    };
    const missing = diagnosticsOf(start, withoutValue, withValue)
      .filter((d) => d.code === 'MISSING_INPUT')
      .map((d) => d.blockId);
    expect(missing.sort()).toEqual(['call', 'g', 'global']);
  });
});
