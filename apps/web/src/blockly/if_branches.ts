/** The "else if" branches of the if blocks, added and removed with +/− buttons. */
import * as Blockly from 'blockly';
import { inEventGroup, mutate } from './blockly_events.js';
import { iconButton } from './variable_blocks.js';

const MINUS_BUTTON = 'BRANCH_MINUS';

/** The number of "else if" branches: the inputs `IF<i>` and `DO<i>` beyond `IF0`. */
function elseIfCount(block: Blockly.Block): number {
  let count = 0;
  while (block.getInput(`IF${count + 1}`)) count++;
  return count;
}

/** Adds or removes "else if" branches at the end; the blocks of removed branches are kept, unplugged. */
function setElseIfCount(block: Blockly.Block, count: number): void {
  let current = elseIfCount(block);
  for (; current < count; current++) {
    const branch = current + 1;
    block
      .appendValueInput(`IF${branch}`)
      .setCheck('Boolean')
      .appendField(Blockly.Msg['CONTROLS_IF_MSG_ELSEIF'] || 'else if');
    block
      .appendStatementInput(`DO${branch}`)
      .appendField(Blockly.Msg['CONTROLS_IF_MSG_THEN'] || 'do');
    // The else branch of the if-else block stays last.
    if (block.getInput('ELSE')) {
      block.moveInputBefore(`IF${branch}`, 'ELSE');
      block.moveInputBefore(`DO${branch}`, 'ELSE');
    }
  }
  for (; current > Math.max(0, count); current--) {
    for (const name of [`IF${current}`, `DO${current}`]) {
      const connection = block.getInput(name)?.connection;
      // Unplugging a shadow would orphan it on the workspace, so it's disposed instead.
      connection?.setShadowState(null);
      connection?.targetBlock()?.unplug();
      block.removeInput(name);
    }
  }
  block.getField(MINUS_BUTTON)?.setVisible(elseIfCount(block) > 0);
}

/** Changes the branch count as one undoable step, together with unplugging removed blocks. */
function changeElseIfCount(block: Blockly.Block, delta: number): void {
  inEventGroup(() => mutate(block, () => setElseIfCount(block, elseIfCount(block) + delta)));
}

/** The branch count of an if block, as `extraState` and in legacy XML (`elseif`). */
const IF_BRANCHES_MIXIN = {
  saveExtraState(this: Blockly.Block): { elseIfCount: number } | null {
    const count = elseIfCount(this);
    return count > 0 ? { elseIfCount: count } : null;
  },
  loadExtraState(this: Blockly.Block, state: { elseIfCount?: number | string }): void {
    const count = Number(state.elseIfCount);
    setElseIfCount(this, Number.isFinite(count) ? count : 0);
  },
};

/** Registers the mutator `edu_if_branches` that gives the if blocks +/− buttons. */
export function registerIfBranches(): void {
  if (Blockly.Extensions.isRegistered('edu_if_branches')) return;
  Blockly.Extensions.registerMutator(
    'edu_if_branches',
    IF_BRANCHES_MIXIN,
    function (this: Blockly.Block) {
      const input = this.getInput('IF0');
      if (!input) return;
      input.insertFieldAt(
        0,
        iconButton('plus', Blockly.Msg['CONTROLS_IF_ADD_BRANCH'] || '+', (block) =>
          changeElseIfCount(block, 1),
        ),
      );
      input.insertFieldAt(
        0,
        iconButton('minus', Blockly.Msg['CONTROLS_IF_REMOVE_BRANCH'] || '-', (block) =>
          changeElseIfCount(block, -1),
        ),
        MINUS_BUTTON,
      );
      this.getField(MINUS_BUTTON)?.setVisible(false);
    },
  );
}
