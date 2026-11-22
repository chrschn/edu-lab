import * as Blockly from 'blockly';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadLabLocale, setBlocklyLocale } from '../blockly/blockly_locale.js';
import { registerNepoBlocks } from '../blockly/nepo_blocks.js';

const BREAK: Blockly.serialization.blocks.State = {
  type: 'controls_flow_statements',
  fields: { FLOW: 'BREAK' },
};

describe('break and continue', () => {
  beforeAll(async () => {
    await loadLabLocale('en');
    setBlocklyLocale('en');
    registerNepoBlocks();
  });

  it('stay enabled and without a warning outside a loop', () => {
    const ws = new Blockly.Workspace();
    const block = Blockly.serialization.blocks.append(BREAK, ws);
    expect(block.onchange).toBeNull();
    block.setDisabledReason(true, 'CONTROL_FLOW_NOT_IN_LOOP');
    expect(block.isEnabled()).toBe(true);
    expect(block.getIcon(Blockly.icons.IconType.WARNING)).toBeUndefined();
  });

  it('load enabled from a program saved with the block disabled outside a loop', () => {
    const ws = new Blockly.Workspace();
    const block = Blockly.serialization.blocks.append(
      { ...BREAK, disabledReasons: ['CONTROL_FLOW_NOT_IN_LOOP'] },
      ws,
    );
    expect(block.isEnabled()).toBe(true);
  });

  it('can still be disabled by the user', () => {
    const ws = new Blockly.Workspace();
    const block = Blockly.serialization.blocks.append(BREAK, ws);
    block.setDisabledReason(true, Blockly.constants.MANUALLY_DISABLED);
    expect(block.isEnabled()).toBe(false);
  });
});
