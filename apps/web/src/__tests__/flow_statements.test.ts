import * as Blockly from 'blockly';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadLabLocale, setBlocklyLocale } from '../blockly/blockly_locale.js';
import { registerNepoBlocks } from '../blockly/nepo_blocks.js';

const BREAK: Blockly.serialization.blocks.State = {
  type: 'controls_flow_statements',
  fields: { FLOW: 'BREAK' },
};

/** The loop Blockly finds around a break block; without one, it disables the block. */
function surroundLoop(block: Blockly.Block): unknown {
  // Blockly's mixin method, which only rendered workspaces call on their own.
  const getSurroundLoop: unknown = Reflect.get(block, 'getSurroundLoop');
  return typeof getSurroundLoop === 'function' ? getSurroundLoop.call(block) : undefined;
}

describe('break and continue', () => {
  beforeAll(async () => {
    await loadLabLocale('en');
    setBlocklyLocale('en');
    registerNepoBlocks();
  });

  it('count as inside the loops of the lab, and as outside without a loop', () => {
    const ws = new Blockly.Workspace();
    const loops = ['robControls_loopForever', 'robControls_for', 'robControls_forEach'].map(
      (type) => Blockly.serialization.blocks.append({ type, inputs: { DO: { block: BREAK } } }, ws),
    );
    for (const loop of loops) {
      const flow = loop.getInputTargetBlock('DO');
      expect(flow && surroundLoop(flow)).toBe(loop);
    }
    expect(surroundLoop(Blockly.serialization.blocks.append(BREAK, ws))).toBeNull();
  });
});
