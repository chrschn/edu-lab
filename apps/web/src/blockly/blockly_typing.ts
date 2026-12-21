/** Typed access to Blockly APIs whose typings use `any` or don't match the runtime. */
import type { BlocklyBlockState, BlocklyWorkspaceState } from '@edulab/core-ast';
import { usesArduinoLoop } from '@edulab/core-ast';
import type { CodegenRuntime } from '@edulab/protocol';
import * as Blockly from 'blockly';
import { placeUnplacedStacks } from './stack_layout.js';
import type { IconName } from '../icons/icons.js';

/** The value of a dropdown, text, or variable field, or `''` if the block has no such field. */
export function getFieldString(block: Blockly.Block, name: string): string {
  const value: unknown = block.getFieldValue(name);
  return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
}

/** Serializes the workspace; Blockly's JSON has the shape of `BlocklyWorkspaceState`. */
export function saveWorkspaceState(ws: Blockly.Workspace): BlocklyWorkspaceState {
  return Blockly.serialization.workspaces.save(ws) as BlocklyWorkspaceState;
}

/** Serializes a block without its next blocks, and with its input blocks if asked. */
export function saveBlockState(block: Blockly.Block, addInputBlocks: boolean): BlocklyBlockState {
  return Blockly.serialization.blocks.save(block, {
    addInputBlocks,
    addNextBlocks: false,
  }) as BlocklyBlockState;
}

/** Replaces the workspace contents with the serialized state; unplaced stacks are laid out. */
export function loadWorkspaceState(state: BlocklyWorkspaceState, ws: Blockly.Workspace): void {
  Blockly.serialization.workspaces.load({ ...state }, ws);
  placeUnplacedStacks(state, ws);
}

/** Locks the loop block attached to `start` on platforms whose `loop()` it represents. */
export function lockArduinoLoopBlock(ws: Blockly.Workspace, runtime: CodegenRuntime): void {
  if (!usesArduinoLoop(runtime)) return;
  const start = ws.getTopBlocks(false).find((b) => b.type === 'robControls_start');
  const next = start?.getNextBlock();
  if (next?.type === 'robControls_loopForever') {
    next.setDeletable(false);
    next.setMovable(false);
    if (!next.getNextBlock()) next.setNextStatement(false);
  }
}

/** A toolbox category with static `contents` or a `custom` flyout callback key. */
export type ToolboxCategory = {
  name: string;
  colour: string;
  eduIcon: IconName;
  toolboxitemid: string;
} & ({ contents: Blockly.utils.toolbox.ToolboxItemInfo[] } | { custom: string });

/** Converts a category to Blockly's type, which lacks `name` on dynamic categories. */
export function toolboxCategory(category: ToolboxCategory): Blockly.utils.toolbox.ToolboxItemInfo {
  const item = { kind: 'category', ...category };
  return item as unknown as Blockly.utils.toolbox.ToolboxItemInfo;
}

/** A flyout label with a CSS class, which Blockly reads but leaves out of `LabelInfo`. */
export function flyoutLabel(text: string, webClass: string): Blockly.utils.toolbox.FlyoutItemInfo {
  const label = { kind: 'label', text, 'web-class': webClass };
  return label as unknown as Blockly.utils.toolbox.FlyoutItemInfo;
}

/** A block definition in `Blockly.Blocks`, which Blockly types as `any`. */
export interface BlockDefinition {
  init?: (this: Blockly.Block) => void;
}

/** The reason Blockly records for disabling a break or continue block outside a loop. */
const FLOW_NOT_IN_LOOP_REASON = 'CONTROL_FLOW_NOT_IN_LOOP';

/** The messages of a Blockly locale module (`blockly/msg/<locale>`). */
export function blocklyLocaleMessages(module: object): Record<string, string> {
  return module as Record<string, string>;
}

/** The registered definition of a block type, if any. */
export function getBlockDefinition(type: string): BlockDefinition | undefined {
  return Blockly.Blocks[type] as BlockDefinition | undefined;
}

/** Keeps the break and continue block enabled outside a loop; the program validation reports it. */
export function keepFlowStatementsEnabled(): void {
  const def = getBlockDefinition('controls_flow_statements');
  if (!def) return;
  const init = def.init;
  def.init = function (this: Blockly.Block) {
    init?.call(this);
    // Blockly's `controls_flow_in_loop_check` mixin disables the block and sets its own warning.
    this.onchange = null;
    // Programs saved with the block disabled outside a loop keep that reason in their state.
    const setDisabledReason = this.setDisabledReason.bind(this);
    this.setDisabledReason = (disabled: boolean, reason: string) => {
      if (reason !== FLOW_NOT_IN_LOOP_REASON) setDisabledReason(disabled, reason);
    };
  };
}
