/** Function definitions, calls, and returns. */
import * as Blockly from 'blockly';
import { STANDARD_CATEGORY_COLORS } from '@edulab/blocks';
import {
  containerExtraState,
  FieldDataType,
  LOCAL_DECLARE,
  plusField,
  uniqueName,
  validateName,
} from './variable_blocks.js';
import { getFieldString } from './blockly_typing.js';
import { inGroupOf, mutate } from './blockly_events.js';

/** Toolbox `custom` key of the dynamic Functions category. */
export const FUNCTIONS_CATEGORY = 'EDU_FUNCTIONS';

const DEF_NO_RETURN = 'robProcedures_defnoreturn';
export const DEF_RETURN = 'robProcedures_defreturn';
const CALL_NO_RETURN = 'robProcedures_callnoreturn';
const CALL_RETURN = 'robProcedures_callreturn';
export const DEFINITION_TYPES = [DEF_NO_RETURN, DEF_RETURN];

/** The signature a call keeps in its `extraState`, in the format of legacy mutations. */
interface Signature {
  name: string;
  args: Array<{ name: string; type: string }>;
  /** Return type, only for functions with a return value. */
  output_type?: string;
}

type CallBlock = Blockly.Block & { signature: Signature };

const isDefinition = (b: Blockly.Block) => DEFINITION_TYPES.includes(b.type);
const isCall = (b: Blockly.Block): b is CallBlock =>
  b.type === CALL_NO_RETURN || b.type === CALL_RETURN;

const MAX_PROCEDURE_ARGS = 64;

function signatureOf(def: Blockly.Block): Signature {
  const args: Signature['args'] = [];

  for (
    let b = def.getInputTargetBlock('ST');
    b && args.length < MAX_PROCEDURE_ARGS;
    b = b.getNextBlock()
  ) {
    if (b.type === LOCAL_DECLARE) {
      args.push({ name: getFieldString(b, 'VAR'), type: getFieldString(b, 'TYPE') });
    }
  }
  const name = String(def.getFieldValue('NAME'));
  return def.type === DEF_RETURN
    ? { name, args, output_type: getFieldString(def, 'TYPE') }
    : { name, args };
}

function normalizeSignature(state: Partial<Signature>): Signature {
  const rawArgs = Array.isArray(state.args) ? state.args.slice(0, MAX_PROCEDURE_ARGS) : [];
  const signature: Signature = {
    name: String(state.name ?? '').slice(0, 200),
    args: rawArgs.map((a) => ({
      name: String(a?.name ?? '').slice(0, 200),
      type: String(a?.type ?? ''),
    })),
  };
  if (state.output_type !== undefined) signature.output_type = String(state.output_type);
  return signature;
}

const sameSignature = (a: Signature, b: Signature) => JSON.stringify(a) === JSON.stringify(b);

const definitionsExcept = (ws: Blockly.Workspace, exclude?: Blockly.Block) =>
  ws.getTopBlocks(false).filter((b) => isDefinition(b) && b !== exclude);

const findDefinition = (ws: Blockly.Workspace, name: string) =>
  definitionsExcept(ws).find((d) => d.getFieldValue('NAME') === name);

const callsTo = (ws: Blockly.Workspace, name: string) =>
  ws.getAllBlocks(false).filter((b): b is CallBlock => isCall(b) && b.signature.name === name);

/** Rebuilds the name label and the `ARG<i>` inputs. Connected arguments are unplugged. */
function setCallShape(call: CallBlock, signature: Signature): void {
  // Label changes are not part of the program, so they are not recorded.
  Blockly.Events.disable();
  try {
    call.setFieldValue(signature.name, 'NAME');
    for (let i = 0; call.getInput(`ARG${i}`); i++) call.removeInput(`ARG${i}`);
    signature.args.forEach((arg, i) => {
      call.appendValueInput(`ARG${i}`).setAlign(Blockly.inputs.Align.RIGHT).appendField(arg.name);
    });
  } finally {
    Blockly.Events.enable();
  }
  call.signature = signature;
}

/** Adapts a call to a changed signature, keeping its arguments connected to their parameters. */
function syncCall(call: CallBlock, signature: Signature): void {
  const oldArgs = call.signature.args;
  const targets = oldArgs.map((_, i) => {
    const target = call.getInputTargetBlock(`ARG${i}`);
    return target && !target.isShadow() ? target : null;
  });
  // Unplugged before and reconnected after the shape change, so undo replays it in order.
  targets.forEach((t) => t?.unplug());
  mutate(call, () => setCallShape(call, signature));

  // Renames and type changes keep the number of parameters: reconnect by position, else by name.
  const byPosition = oldArgs.length === signature.args.length;
  const reconnected = new Set<number>();
  signature.args.forEach((arg, i) => {
    const j = byPosition
      ? i
      : oldArgs.findIndex((a, k) => !reconnected.has(k) && a.name === arg.name);
    const target = j >= 0 ? targets[j] : null;
    const connection = call.getInput(`ARG${i}`)?.connection;
    if (!target?.outputConnection || !connection) return;
    reconnected.add(j);
    connection.connect(target.outputConnection);
  });
  // Arguments of removed parameters are left next to the call.
  targets.forEach((t, j) => {
    if (t && !reconnected.has(j)) t.moveBy(30, 15);
  });
}

function onCallChange(this: CallBlock, e: Blockly.Events.Abstract): void {
  if (this.isInFlyout || e.isUiEvent || !e.recordUndo || this.isDeadOrDying()) return;
  const def = findDefinition(this.workspace, this.signature.name);
  if (!def) {
    // Delete calls of a deleted definition.
    const deleted =
      e.type === Blockly.Events.BLOCK_DELETE
        ? (e as Blockly.Events.BlockDelete).oldJson
        : undefined;
    if (
      deleted &&
      DEFINITION_TYPES.includes(deleted.type) &&
      deleted.fields?.['NAME'] === this.signature.name
    ) {
      inGroupOf(e, () => this.dispose(true));
    }
    return;
  }
  const signature = signatureOf(def);
  if (!sameSignature(signature, this.signature)) {
    inGroupOf(e, () => syncCall(this, signature));
  }
}

/** Makes a renamed function unique and renames its calls. */
function renameFunction(def: Blockly.Block, oldName: string, newName: string): void {
  const ws = def.workspace;
  const otherNames = definitionsExcept(ws, def).map((d) => String(d.getFieldValue('NAME')));
  // Follow-up of a name made unique below: the calls of `oldName` belong to another function.
  if (otherNames.some((n) => n.toLowerCase() === oldName.toLowerCase())) return;
  const legalName = uniqueName(newName, otherNames);
  if (legalName !== newName) def.setFieldValue(legalName, 'NAME');
  for (const call of callsTo(ws, oldName)) {
    syncCall(call, { ...call.signature, name: legalName });
  }
}

function onDefinitionChange(this: Blockly.Block, e: Blockly.Events.Abstract): void {
  if (this.isInFlyout || !e.recordUndo) return;
  if (
    e.type === Blockly.Events.BLOCK_CREATE &&
    (e as Blockly.Events.BlockCreate).ids?.includes(this.id)
  ) {
    // New, pasted, or duplicated definitions get a unique name.
    const name = String(this.getFieldValue('NAME'));
    const otherNames = definitionsExcept(this.workspace, this).map((d) =>
      String(d.getFieldValue('NAME')),
    );
    const legalName = uniqueName(name, otherNames);
    if (legalName !== name) inGroupOf(e, () => this.setFieldValue(legalName, 'NAME'));
  } else if (e.type === Blockly.Events.BLOCK_CHANGE) {
    const change = e as Blockly.Events.BlockChange;
    if (change.blockId !== this.id || change.element !== 'field' || change.name !== 'NAME') return;
    inGroupOf(change, () => renameFunction(this, String(change.oldValue), String(change.newValue)));
  }
}

function initDefinition(block: Blockly.Block, withReturn: boolean): void {
  block
    .appendDummyInput()
    .appendField(plusField())
    .appendField(Blockly.Msg['PROCEDURES_DEF_TITLE'] || 'function')
    .appendField(new Blockly.FieldTextInput('doSomething', validateName), 'NAME');
  block.appendStatementInput('STACK').appendField(Blockly.Msg['CONTROLS_REPEAT_INPUT_DO'] || 'do');
  if (withReturn) {
    block
      .appendValueInput('RETURN')
      .setAlign(Blockly.inputs.Align.RIGHT)
      .appendField(Blockly.Msg['PROCEDURES_DEFRETURN_RETURN'] || 'return')
      .appendField(new FieldDataType() as Blockly.Field, 'TYPE');
  }
  block.setColour(STANDARD_CATEGORY_COLORS.FUNCTIONS);
}

function callBlock(withReturn: boolean) {
  return {
    init(this: CallBlock) {
      this.appendDummyInput().appendField(new Blockly.FieldLabel(''), 'NAME');
      if (withReturn) {
        this.setOutput(true);
      } else {
        this.setPreviousStatement(true);
        this.setNextStatement(true);
      }
      this.setColour(STANDARD_CATEGORY_COLORS.FUNCTIONS);
      this.signature = { name: '', args: [] };
    },
    saveExtraState(this: CallBlock) {
      return this.signature;
    },
    loadExtraState(this: CallBlock, state: Partial<Signature>) {
      setCallShape(this, normalizeSignature(state));
    },
    onchange: onCallChange,
  };
}

type IfReturnBlock = Blockly.Block & { hasReturnValue: boolean };

/** Shows the `VALUE` input for a returned value, or only the "return" label. */
function setIfReturnShape(block: IfReturnBlock, hasReturnValue: boolean): void {
  if (block.getInput('VALUE')) {
    if (block.hasReturnValue === hasReturnValue) return;
    block.removeInput('VALUE');
  }
  const input = hasReturnValue ? block.appendValueInput('VALUE') : block.appendDummyInput('VALUE');
  input.appendField(Blockly.Msg['PROCEDURES_DEFRETURN_RETURN'] || 'return');
  block.hasReturnValue = hasReturnValue;
}

/** Adapts the block to the surrounding function: with or without a returned value. */
function onIfReturnChange(this: IfReturnBlock, e: Blockly.Events.Abstract): void {
  if (this.isInFlyout || e.isUiEvent || !e.recordUndo || this.isDeadOrDying()) return;
  let def = this.getSurroundParent();
  while (def && !isDefinition(def)) def = def.getSurroundParent();
  const hasReturnValue = def?.type === DEF_RETURN;
  if (!def || hasReturnValue === this.hasReturnValue) return;
  inGroupOf(e, () => {
    // Unplugged before the shape change, so undo replays it in order.
    const value = this.getInputTargetBlock('VALUE');
    if (value && !value.isShadow()) {
      value.unplug();
      value.moveBy(30, 15);
    }
    mutate(this, () => setIfReturnShape(this, hasReturnValue));
  });
}

/** Registers function definitions, calls, and the conditional return. */
export function registerProcedureBlocks(): void {
  Blockly.Blocks[DEF_NO_RETURN] = {
    init(this: Blockly.Block) {
      initDefinition(this, false);
    },
    ...containerExtraState,
    onchange: onDefinitionChange,
  };

  Blockly.Blocks[DEF_RETURN] = {
    init(this: Blockly.Block) {
      initDefinition(this, true);
    },
    ...containerExtraState,
    onchange: onDefinitionChange,
  };

  Blockly.Blocks[CALL_NO_RETURN] = callBlock(false);
  Blockly.Blocks[CALL_RETURN] = callBlock(true);

  // Outside of a function, the validator reports it.
  Blockly.Blocks['robProcedures_ifreturn'] = {
    init(this: IfReturnBlock) {
      this.appendValueInput('CONDITION')
        .setCheck('Boolean')
        .appendField(Blockly.Msg['CONTROLS_IF_MSG_IF'] || 'if');
      setIfReturnShape(this, true);
      this.setInputsInline(true);
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(STANDARD_CATEGORY_COLORS.FUNCTIONS);
    },
    // `value` is the legacy mutation attribute, `1` or `0`.
    saveExtraState(this: IfReturnBlock) {
      return { value: this.hasReturnValue ? 1 : 0 };
    },
    loadExtraState(this: IfReturnBlock, state: { value?: number | string }) {
      setIfReturnShape(this, Number(state.value ?? 1) === 1);
    },
    onchange: onIfReturnChange,
  };
}

let functionToolboxBlocks: Blockly.utils.toolbox.BlockInfo[] = [];

/** Sets the robot's function blocks, shown above the calls in the Functions category. */
export function setFunctionToolboxBlocks(blocks: Blockly.utils.toolbox.BlockInfo[]): void {
  functionToolboxBlocks = blocks;
}

/** Contents of the dynamic Functions category. */
export function functionsFlyout(ws: Blockly.Workspace): Blockly.utils.toolbox.FlyoutItemInfoArray {
  const calls = ws
    .getTopBlocks(true)
    .filter(isDefinition)
    .map(
      (def): Blockly.utils.toolbox.BlockInfo => ({
        kind: 'block',
        type: def.type === DEF_RETURN ? CALL_RETURN : CALL_NO_RETURN,
        extraState: signatureOf(def),
      }),
    );
  const last = functionToolboxBlocks.length - 1;
  return [
    // Larger gap between the robot's blocks and the calls.
    ...functionToolboxBlocks.map((b, i) => (i === last && calls.length ? { ...b, gap: 24 } : b)),
    ...calls,
  ];
}
