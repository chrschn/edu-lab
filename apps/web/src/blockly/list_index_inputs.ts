/** The index inputs of the list blocks, shown only for the positions that take an index. */
import * as Blockly from 'blockly';

/** The position fields of the list blocks and the index inputs they control. */
const POSITION_INPUTS: ReadonlyArray<readonly [field: string, input: string]> = [
  ['WHERE', 'AT'],
  ['WHERE1', 'AT1'],
  ['WHERE2', 'AT2'],
];

/** Whether a list position counts an index, unlike `FIRST` and `LAST`. */
const takesIndex = (position: unknown) => position === 'FROM_START' || position === 'FROM_END';

/** Shows or hides an index input; its shadow stays, a block plugged into it is unplugged. */
function showIndexInput(block: Blockly.Block, inputName: string, visible: boolean): void {
  // Only rendered blocks hide inputs; code generation ignores the index of `FIRST` and `LAST`.
  if (!(block instanceof Blockly.BlockSvg) || block.isCollapsed()) return;
  const input = block.getInput(inputName);
  if (!input || input.isVisible() === visible) return;
  // A block in a hidden input would be out of reach, so it's moved out; its shadow takes its place.
  const target = input.connection?.targetBlock();
  if (!visible && target && !target.isShadow()) target.unplug();
  input.setVisible(visible);
  void block.queueRender();
}

/** Shows the index inputs of the block's current positions. */
function syncIndexInputs(block: Blockly.Block): void {
  for (const [fieldName, inputName] of POSITION_INPUTS) {
    const field = block.getField(fieldName);
    if (field) showIndexInput(block, inputName, takesIndex(field.getValue()));
  }
}

/** Registers the `edu_list_index_inputs` extension, which follows the block's position fields. */
export function registerListIndexInputs(): void {
  if (Blockly.Extensions.isRegistered('edu_list_index_inputs')) return;
  Blockly.Extensions.register('edu_list_index_inputs', function (this: Blockly.Block) {
    for (const [fieldName, inputName] of POSITION_INPUTS) {
      // Runs before the field's change event, so undo shows the input before reconnecting to it.
      this.getField(fieldName)?.setValidator(function (this: Blockly.Field, value: unknown) {
        const block = this.getSourceBlock();
        if (block) showIndexInput(block, inputName, takesIndex(value));
        return undefined;
      });
    }
    // Expanding a block shows all its inputs, so the hidden ones are hidden again afterwards.
    this.setOnChange(function (this: Blockly.Block, e: Blockly.Events.Abstract) {
      if (e instanceof Blockly.Events.BlockChange && e.blockId === this.id) {
        if (e.element === 'collapsed' && e.newValue === false) syncIndexInputs(this);
      }
    });
  });
}
