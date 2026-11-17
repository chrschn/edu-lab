import * as Blockly from 'blockly';
import { beforeAll, describe, expect, it } from 'vitest';
import { registerNepoBlocks } from '../blockly/nepo_blocks.js';
import { computeTypeHints } from '../blockly/type_hints.js';
import { addDeclaration } from '../blockly/variable_blocks.js';
import { getFieldString } from '../blockly/blockly_typing.js';

const append = (ws: Blockly.Workspace, state: Blockly.serialization.blocks.State) =>
  Blockly.serialization.blocks.append(state, ws);

/** The hints of a block as plain data. */
const hintsOf = (block: Blockly.Block) => {
  const { output, inputs } = computeTypeHints(block);
  return { output, inputs: Object.fromEntries(inputs) };
};

describe('type hints', () => {
  beforeAll(() => registerNepoBlocks());

  it('marks the empty inputs and the free output with their types', () => {
    const ws = new Blockly.Workspace();
    const arithmetic = append(ws, { type: 'math_arithmetic', fields: { OP: 'ADD' } });
    expect(hintsOf(arithmetic)).toEqual({ output: 'number', inputs: { A: 'number', B: 'number' } });
    const and = append(ws, { type: 'logic_operation', fields: { OP: 'AND' } });
    expect(hintsOf(and)).toEqual({ output: 'boolean', inputs: { A: 'boolean', B: 'boolean' } });
    const length = append(ws, { type: 'robLists_length' });
    expect(hintsOf(length)).toEqual({ output: 'number', inputs: { VALUE: 'array' } });
  });

  it('gives no hint to inputs that accept several types', () => {
    const ws = new Blockly.Workspace();
    const join = append(ws, { type: 'robText_join' });
    expect(hintsOf(join)).toEqual({ output: 'string', inputs: {} });
  });

  it('leaves out filled inputs and connected outputs', () => {
    const ws = new Blockly.Workspace();
    const arithmetic = append(ws, {
      type: 'math_arithmetic',
      fields: { OP: 'ADD' },
      inputs: { A: { block: { type: 'math_number', fields: { NUM: 1 } } } },
    });
    const operand = arithmetic.getInputTargetBlock('A');
    expect(hintsOf(arithmetic).inputs).toEqual({ B: 'number' });
    expect(operand && hintsOf(operand)).toEqual({ output: undefined, inputs: {} });
  });

  it('follows the declared type of a variable', () => {
    const ws = new Blockly.Workspace();
    const start = append(ws, { type: 'robControls_start' });
    const declaration = addDeclaration(start);
    declaration.setFieldValue('String', 'TYPE');
    const getter = append(ws, {
      type: 'variables_get',
      fields: { VAR: getFieldString(declaration, 'VAR') },
    });
    expect(hintsOf(getter).output).toBe('string');
    declaration.setFieldValue('Boolean', 'TYPE');
    expect(hintsOf(getter).output).toBe('boolean');
  });

  it('falls back to the static check of blocks without type rules', () => {
    const ws = new Blockly.Workspace();
    Blockly.common.defineBlocksWithJsonArray([
      { type: 'test_type_hint_reporter', message0: 'x', output: 'Boolean' },
    ]);
    expect(hintsOf(append(ws, { type: 'test_type_hint_reporter' })).output).toBe('boolean');
  });
});
