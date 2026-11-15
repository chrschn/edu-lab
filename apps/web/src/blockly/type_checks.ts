/** Type checks of the editor: which blocks fit an input, with the type rules of `core_ast`. */
import type {
  BlocklyBlockState,
  MethodSignature,
  NepoDataType,
  TypeMismatch,
  TypeScope,
} from '@edulab/core-ast';
import {
  expressionTypeMismatches,
  normalizeDataType,
  parseExprBlock,
  parseStatementChain,
  statementTypeMismatches,
} from '@edulab/core-ast';
import * as Blockly from 'blockly';
import { DEF_RETURN, DEFINITION_TYPES } from './procedure_blocks.js';
import {
  DeclarationConnectionChecker,
  GLOBAL_DECLARE,
  LOCAL_DECLARE,
  setVariableFilter,
} from './variable_blocks.js';
import { getFieldString, saveBlockState } from './blockly_typing.js';

/** The declared variables of a declaration list (`ST` input), with their types. */
function declarations(container: Blockly.Block, type: string): Array<[string, NepoDataType]> {
  const result: Array<[string, NepoDataType]> = [];
  for (let b = container.getInputTargetBlock('ST'); b; b = b.getNextBlock()) {
    if (b.type === type)
      result.push([getFieldString(b, 'VAR'), normalizeDataType(getFieldString(b, 'TYPE'))]);
  }
  return result;
}

/** The types known at `block`: variables visible there, functions, and the return type. */
export function scopeAt(block: Blockly.Block): TypeScope {
  const ws = block.workspace;
  const variables = new Map<string, NepoDataType>();
  for (const start of ws.getTopBlocks(false).filter((b) => b.type === 'robControls_start')) {
    for (const [name, type] of declarations(start, GLOBAL_DECLARE)) variables.set(name, type);
  }

  const methods = new Map<string, MethodSignature>();
  for (const def of ws.getTopBlocks(false).filter((b) => DEFINITION_TYPES.includes(b.type))) {
    methods.set(getFieldString(def, 'NAME'), {
      parameters: declarations(def, LOCAL_DECLARE).map(([, type]) => type),
      returnType: returnTypeOf(def),
    });
  }

  const root = block.getRootBlock();
  const inFunction = DEFINITION_TYPES.includes(root.type);
  if (inFunction) {
    for (const [name, type] of declarations(root, LOCAL_DECLARE)) variables.set(name, type);
  }
  // Inner loops hide the variables of outer ones, so they are added last.
  const loops: Blockly.Block[] = [];
  for (let p = block.getSurroundParent(); p; p = p.getSurroundParent()) {
    if (p.type === 'robControls_for' || p.type === 'robControls_forEach') loops.unshift(p);
  }
  for (const loop of loops) {
    const type =
      loop.type === 'robControls_for' ? 'NUMBER' : normalizeDataType(getFieldString(loop, 'TYPE'));
    variables.set(getFieldString(loop, 'VAR'), type);
  }
  return { variables, methods, ...(inFunction ? { returnType: returnTypeOf(root) } : {}) };
}

function returnTypeOf(def: Blockly.Block): NepoDataType {
  return def.type === DEF_RETURN ? normalizeDataType(getFieldString(def, 'TYPE')) : 'VOID';
}

/** `parent` with its value inputs, and `child` (or nothing) in its input `inputName`. */
function fragment(
  parent: Blockly.Block,
  inputName: string,
  child: BlocklyBlockState | undefined,
): BlocklyBlockState {
  // Statement inputs and next blocks don't affect the types of value inputs, so they are left out.
  const state = saveBlockState(parent, false);
  const inputs: NonNullable<BlocklyBlockState['inputs']> = {};
  for (const input of parent.inputList) {
    if (input.type !== Blockly.inputs.inputTypes.VALUE || input.name === inputName) continue;
    const target = input.connection?.targetBlock();
    if (target) inputs[input.name] = { block: saveBlockState(target, true) };
  }
  if (child) inputs[inputName] = { block: child };
  return { ...state, inputs };
}

function mismatchesOf(state: BlocklyBlockState, parent: Blockly.Block): TypeMismatch[] {
  const scope = scopeAt(parent);
  if (parent.outputConnection) return expressionTypeMismatches(parseExprBlock(state), scope);
  const [stmt] = parseStatementChain(state);
  return stmt ? statementTypeMismatches(stmt, scope) : [];
}

/** The IDs of a block and the blocks in its inputs. */
function blockIds(state: BlocklyBlockState, ids = new Set<string>()): Set<string> {
  ids.add(state.id);
  for (const input of Object.values(state.inputs ?? {})) {
    if (input.block) blockIds(input.block, ids);
  }
  return ids;
}

const sameMismatch = (a: TypeMismatch, b: TypeMismatch) =>
  a.blockId === b.blockId && a.expected === b.expected && a.actual === b.actual;

/** Whether `child` fits the input `inputName` of `parent` without adding a type mismatch. */
export function fitsInput(
  parent: Blockly.Block,
  inputName: string,
  child: BlocklyBlockState,
): boolean {
  const before = mismatchesOf(fragment(parent, inputName, undefined), parent);
  const after = mismatchesOf(fragment(parent, inputName, child), parent);
  // Mismatches inside the child are already there, wherever it goes.
  const inChild = blockIds(child);
  inChild.delete(child.id);
  return after.every((m) => inChild.has(m.blockId) || before.some((b) => sameMismatch(m, b)));
}

/** Refuses dragging a block into a value input where its type doesn't fit. */
class TypeConnectionChecker extends DeclarationConnectionChecker {
  // Drag checks only run while dragging, so loading and reconnecting never drop a connection.
  override doDragChecks(
    a: Blockly.RenderedConnection,
    b: Blockly.RenderedConnection,
    distance: number,
  ): boolean {
    if (!super.doDragChecks(a, b, distance)) return false;
    const input = [a, b].find((c) => c.type === Blockly.ConnectionType.INPUT_VALUE);
    const output = [a, b].find((c) => c.type === Blockly.ConnectionType.OUTPUT_VALUE);
    const inputName = input?.getParentInput()?.name;
    if (!input || !output || !inputName) return true;
    return fitsInput(
      input.getSourceBlock(),
      inputName,
      saveBlockState(output.getSourceBlock(), true),
    );
  }
}

/** Whether the variable `name` fits where the reference `block` uses it. */
function variableFits(block: Blockly.Block, name: string): boolean {
  const type = scopeAt(block).variables.get(name) ?? 'ANY';
  const fits = (expected: NepoDataType) => type === 'ANY' || type === expected;
  if (block.type === 'math_change') return fits('NUMBER');
  if (block.type === 'robText_append') return fits('STRING');
  const target = block.outputConnection?.targetConnection;
  const inputName = target?.getParentInput()?.name;
  if (block.type !== 'variables_get' || !target || !inputName) return true;
  const getter: BlocklyBlockState = { type: 'variables_get', id: block.id, fields: { VAR: name } };
  return fitsInput(target.getSourceBlock(), inputName, getter);
}

/** Registers the type checks of connections and variable dropdowns. */
export function registerTypeChecks(): void {
  // Replaces the default checker of all workspaces.
  Blockly.registry.register(
    Blockly.registry.Type.CONNECTION_CHECKER,
    Blockly.registry.DEFAULT,
    TypeConnectionChecker,
    true,
  );
  setVariableFilter(variableFits);
}
