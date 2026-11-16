/** Helpers that group Blockly events, so that one undo reverts a whole change. */
import * as Blockly from 'blockly';

/** Runs `fn` in the current event group, or in a new one, so that one undo reverts it. */
export function inEventGroup<T>(fn: () => T): T {
  const existing = Blockly.Events.getGroup();
  if (!existing) Blockly.Events.setGroup(true);
  try {
    return fn();
  } finally {
    if (!existing) Blockly.Events.setGroup(false);
  }
}

/** Runs `fn` in the event group of `trigger`, so that one undo reverts both. */
export function inGroupOf(trigger: Blockly.Events.Abstract, fn: () => void): void {
  const previousGroup = Blockly.Events.getGroup();
  trigger.group ||= Blockly.utils.idGenerator.genUid();
  Blockly.Events.setGroup(trigger.group);
  try {
    fn();
  } finally {
    Blockly.Events.setGroup(previousGroup);
  }
}

/** Runs `fn`, which changes the block's `extraState`, and records the change for undo. */
export function mutate(block: Blockly.Block, fn: () => void): void {
  const extraState = () =>
    Blockly.Events.BlockChange.getExtraBlockState_(block as Blockly.BlockSvg);
  const oldState = extraState();
  fn();
  const newState = extraState();
  if (oldState !== newState) {
    const BlockChange = Blockly.Events.get(Blockly.Events.BLOCK_CHANGE);
    Blockly.Events.fire(new BlockChange(block, 'mutation', null, oldState, newState));
  }
}
