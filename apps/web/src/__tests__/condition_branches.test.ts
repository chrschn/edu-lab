import * as Blockly from 'blockly';
import { beforeAll, describe, expect, it } from 'vitest';
import { registerNepoBlocks } from '../blockly/nepo_blocks.js';

const inputNames = (block: Blockly.Block) => block.inputList.map((input) => input.name);

describe('condition branches', () => {
  beforeAll(() => registerNepoBlocks());

  it('adds "else if" branches before the else branch', () => {
    const ws = new Blockly.Workspace();
    const block = ws.newBlock('robControls_ifElse');
    block.loadExtraState?.({ elseIfCount: 2 });
    expect(inputNames(block)).toEqual(['IF0', 'DO0', 'IF1', 'DO1', 'IF2', 'DO2', 'ELSE']);
    expect(block.saveExtraState?.()).toEqual({ elseIfCount: 2 });
    ws.dispose();
  });

  it('loads the branches of saved and legacy programs', () => {
    const ws = new Blockly.Workspace();
    const block = Blockly.serialization.blocks.append(
      {
        type: 'robControls_if',
        // Imported legacy XML may store the count as a string.
        extraState: { elseIfCount: '1' },
        inputs: { IF1: { block: { type: 'logic_boolean', fields: { BOOL: 'FALSE' } } } },
      },
      ws,
    );
    expect(inputNames(block)).toEqual(['IF0', 'DO0', 'IF1', 'DO1']);
    expect(block.getInputTargetBlock('IF1')?.type).toBe('logic_boolean');
    ws.dispose();
  });

  it('keeps the blocks of removed branches, unplugged', () => {
    const ws = new Blockly.Workspace();
    const block = ws.newBlock('robControls_if');
    block.loadExtraState?.({ elseIfCount: 1 });
    const condition = ws.newBlock('logic_boolean');
    const statement = ws.newBlock('robControls_wait_time');
    const { outputConnection } = condition;
    const { previousConnection } = statement;
    if (!outputConnection || !previousConnection) throw new Error('blocks without connections');
    block.getInput('IF1')?.connection?.connect(outputConnection);
    block.getInput('DO1')?.connection?.connect(previousConnection);
    block.loadExtraState?.({ elseIfCount: 0 });
    expect(inputNames(block)).toEqual(['IF0', 'DO0']);
    expect(block.saveExtraState?.()).toBeNull();
    expect(condition.isDisposed()).toBe(false);
    expect(condition.getParent()).toBeNull();
    expect(statement.isDisposed()).toBe(false);
    expect(statement.getParent()).toBeNull();
    ws.dispose();
  });

  it('adds "or wait until" branches to the wait block', () => {
    const ws = new Blockly.Workspace();
    const block = Blockly.serialization.blocks.append(
      {
        type: 'robControls_wait',
        // Legacy XML stores the count as `wait`, imported as `waitCount`.
        extraState: { waitCount: 2 },
        inputs: { WAIT2: { block: { type: 'logic_boolean' } } },
      },
      ws,
    );
    expect(inputNames(block)).toEqual(['WAIT0', 'DO0', 'WAIT1', 'DO1', 'WAIT2', 'DO2']);
    expect(block.getInputTargetBlock('WAIT2')?.type).toBe('logic_boolean');
    expect(block.saveExtraState?.()).toEqual({ waitCount: 2 });
    block.loadExtraState?.({ waitCount: 0 });
    expect(inputNames(block)).toEqual(['WAIT0', 'DO0']);
    expect(block.saveExtraState?.()).toBeNull();
    ws.dispose();
  });
});
