/** The extra condition branches of the if and wait blocks, added and removed with +/− buttons. */
import type { MessageKey } from '@edulab/i18n';
import * as Blockly from 'blockly';
import { inEventGroup, mutate } from './blockly_events.js';
import { iconButton } from './variable_blocks.js';

const MINUS_BUTTON = 'BRANCH_MINUS';

/** Our messages, and the built-in Blockly messages the branches reuse. */
type BranchMessage =
  | MessageKey
  | 'CONTROLS_IF_MSG_ELSEIF'
  | 'CONTROLS_IF_MSG_THEN'
  | 'CONTROLS_REPEAT_INPUT_DO';

/** How a block names, labels and saves its extra branches. */
interface BranchKind {
  mutator: 'edu_if_branches' | 'edu_wait_branches';
  /** Prefix of the condition inputs; the statement inputs are `DO<i>`. */
  conditionPrefix: 'IF' | 'WAIT';
  /** The `extraState` key holding the number of extra branches. */
  countKey: 'elseIfCount' | 'waitCount';
  labelKey: BranchMessage;
  labelFallback: string;
  doLabelKey: BranchMessage;
  addTooltipKey: BranchMessage;
  removeTooltipKey: BranchMessage;
}

const IF_BRANCHES: BranchKind = {
  mutator: 'edu_if_branches',
  conditionPrefix: 'IF',
  countKey: 'elseIfCount',
  labelKey: 'CONTROLS_IF_MSG_ELSEIF',
  labelFallback: 'else if',
  doLabelKey: 'CONTROLS_IF_MSG_THEN',
  addTooltipKey: 'CONTROLS_IF_ADD_BRANCH',
  removeTooltipKey: 'CONTROLS_IF_REMOVE_BRANCH',
};

const WAIT_BRANCHES: BranchKind = {
  mutator: 'edu_wait_branches',
  conditionPrefix: 'WAIT',
  countKey: 'waitCount',
  labelKey: 'WAIT_OR',
  labelFallback: 'or wait until',
  doLabelKey: 'CONTROLS_REPEAT_INPUT_DO',
  addTooltipKey: 'WAIT_ADD_BRANCH',
  removeTooltipKey: 'WAIT_REMOVE_BRANCH',
};

/** The number of extra branches: the inputs `<prefix><i>` and `DO<i>` beyond the first. */
function branchCount(block: Blockly.Block, kind: BranchKind): number {
  let count = 0;
  while (block.getInput(`${kind.conditionPrefix}${count + 1}`)) count++;
  return count;
}

const MAX_CONDITION_BRANCHES = 64;

/** Adds or removes branches at the end; the blocks of removed branches are kept, unplugged. */
function setBranchCount(block: Blockly.Block, kind: BranchKind, count: number): void {
  const target = Math.min(MAX_CONDITION_BRANCHES, Math.max(0, Math.floor(count)));
  let current = branchCount(block, kind);
  for (; current < target; current++) {
    const branch = current + 1;
    const condition = `${kind.conditionPrefix}${branch}`;
    block
      .appendValueInput(condition)
      .setCheck('Boolean')
      .appendField(Blockly.Msg[kind.labelKey] || kind.labelFallback);
    block.appendStatementInput(`DO${branch}`).appendField(Blockly.Msg[kind.doLabelKey] || 'do');
    // The else branch of the if-else block stays last.
    if (block.getInput('ELSE')) {
      block.moveInputBefore(condition, 'ELSE');
      block.moveInputBefore(`DO${branch}`, 'ELSE');
    }
  }
  for (; current > target; current--) {
    for (const name of [`${kind.conditionPrefix}${current}`, `DO${current}`]) {
      const connection = block.getInput(name)?.connection;
      // Unplugging a shadow would orphan it on the workspace, so it's disposed instead.
      connection?.setShadowState(null);
      connection?.targetBlock()?.unplug();
      block.removeInput(name);
    }
  }
  block.getField(MINUS_BUTTON)?.setVisible(branchCount(block, kind) > 0);
}

/** Changes the branch count as one undoable step, together with unplugging removed blocks. */
function changeBranchCount(block: Blockly.Block, kind: BranchKind, delta: number): void {
  inEventGroup(() =>
    mutate(block, () => setBranchCount(block, kind, branchCount(block, kind) + delta)),
  );
}

/** Saves the branch count as `extraState`; legacy XML (`elseif`, `wait`) is mapped on import. */
function branchesMixin(kind: BranchKind): object {
  return {
    saveExtraState(this: Blockly.Block): Record<string, number> | null {
      const count = branchCount(this, kind);
      return count > 0 ? { [kind.countKey]: count } : null;
    },
    loadExtraState(this: Blockly.Block, state: Record<string, unknown>): void {
      const count = Number(state[kind.countKey]);
      setBranchCount(this, kind, Number.isFinite(count) ? count : 0);
    },
  };
}

function registerBranches(kind: BranchKind): void {
  if (Blockly.Extensions.isRegistered(kind.mutator)) return;
  Blockly.Extensions.registerMutator(
    kind.mutator,
    branchesMixin(kind),
    function (this: Blockly.Block) {
      const input = this.getInput(`${kind.conditionPrefix}0`);
      if (!input) return;
      input.insertFieldAt(
        0,
        iconButton('plus', Blockly.Msg[kind.addTooltipKey] || '+', (block) =>
          changeBranchCount(block, kind, 1),
        ),
      );
      input.insertFieldAt(
        0,
        iconButton('minus', Blockly.Msg[kind.removeTooltipKey] || '-', (block) =>
          changeBranchCount(block, kind, -1),
        ),
        MINUS_BUTTON,
      );
      this.getField(MINUS_BUTTON)?.setVisible(false);
    },
  );
}

/** Registers the mutators `edu_if_branches` and `edu_wait_branches` that add +/− buttons. */
export function registerConditionBranches(): void {
  registerBranches(IF_BRANCHES);
  registerBranches(WAIT_BRANCHES);
}
