/** The get block of lists, which is a statement in its `REMOVE` mode and a value otherwise. */
import * as Blockly from 'blockly';

/** Turns the block into a statement or a value; a connected block is unplugged first. */
function setStatement(block: Blockly.Block, statement: boolean): void {
  if (statement === !block.outputConnection) return;
  block.unplug(true);
  if (statement) {
    block.setOutput(false);
    block.setPreviousStatement(true);
    block.setNextStatement(true);
  } else {
    block.setPreviousStatement(false);
    block.setNextStatement(false);
    block.setOutput(true);
  }
}

/** Whether the block is a statement, as `extraState` and in legacy XML (`statement`). */
const LIST_GET_MODE_MIXIN = {
  saveExtraState(this: Blockly.Block): { statement: true } | null {
    return this.outputConnection ? null : { statement: true };
  },
  loadExtraState(this: Blockly.Block, state: { statement?: boolean | string }): void {
    setStatement(this, state.statement === true || state.statement === 'true');
  },
};

/** Registers the `edu_list_get_mode` mutator, which follows the block's `MODE` field. */
export function registerListGetMode(): void {
  if (Blockly.Extensions.isRegistered('edu_list_get_mode')) return;
  Blockly.Extensions.registerMutator(
    'edu_list_get_mode',
    LIST_GET_MODE_MIXIN,
    function (this: Blockly.Block) {
      // Changed before the field's change event, so undo restores the shape before reconnecting.
      this.getField('MODE')?.setValidator(function (this: Blockly.Field, value: unknown) {
        const block = this.getSourceBlock();
        if (block) setStatement(block, value === 'REMOVE');
        return undefined;
      });
    },
  );
}
