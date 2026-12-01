/** Type checks of the editor: which blocks fit an input, with the type rules of `core_ast`. */
import type {
  BlocklyBlockState,
  ExpectedType,
  MethodSignature,
  NepoDataType,
  TypeMismatch,
  TypeScope,
} from '@edulab/core-ast';
import {
  expressionType,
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
import { currentRobot } from './robot_features.js';

/** The declared variables of a declaration list (`ST` input), with their types. */
function declarations(container: Blockly.Block, type: string): Array<[string, NepoDataType]> {
  const result: Array<[string, NepoDataType]> = [];
  for (let b = container.getInputTargetBlock('ST'); b; b = b.getNextBlock()) {
    if (b.type === type)
      result.push([getFieldString(b, 'VAR'), normalizeDataType(getFieldString(b, 'TYPE'))]);
  }
  return result;
}

/** The signatures of the functions defined in `ws`. */
function methodsOf(ws: Blockly.Workspace): Map<string, MethodSignature> {
  const methods = new Map<string, MethodSignature>();
  for (const def of ws.getTopBlocks(false).filter((b) => DEFINITION_TYPES.includes(b.type))) {
    methods.set(getFieldString(def, 'NAME'), {
      parameters: declarations(def, LOCAL_DECLARE).map(([, type]) => type),
      returnType: returnTypeOf(def),
    });
  }
  return methods;
}

/** The type of a loop's variable. */
function loopVariableType(loop: Blockly.Block): NepoDataType {
  return loop.type === 'robControls_for'
    ? 'NUMBER'
    : normalizeDataType(getFieldString(loop, 'TYPE'));
}

/** The types of a flyout's blocks: all variables and functions of the workspace it serves. */
function flyoutScope(target: Blockly.Workspace): TypeScope {
  // The flyout offers each variable name once, so a name declared with several types is `ANY`.
  const variables = new Map<string, NepoDataType>();
  const add = (name: string, type: NepoDataType) =>
    variables.set(name, (variables.get(name) ?? type) === type ? type : 'ANY');
  for (const b of target.getAllBlocks(false)) {
    if (b.type === GLOBAL_DECLARE || b.type === LOCAL_DECLARE) {
      add(getFieldString(b, 'VAR'), normalizeDataType(getFieldString(b, 'TYPE')));
    } else if (b.type === 'robControls_for' || b.type === 'robControls_forEach') {
      add(getFieldString(b, 'VAR'), loopVariableType(b));
    }
  }
  return { variables, methods: methodsOf(target), features: currentRobot()?.codegen.features };
}

/** The types known at `block`: variables visible there, functions, and the return type. */
function scopeAt(block: Blockly.Block): TypeScope {
  const ws = block.workspace;
  const target = ws instanceof Blockly.WorkspaceSvg ? ws.targetWorkspace : null;
  if (ws.isFlyout && target) return flyoutScope(target);

  const variables = new Map<string, NepoDataType>();
  for (const start of ws.getTopBlocks(false).filter((b) => b.type === 'robControls_start')) {
    for (const [name, type] of declarations(start, GLOBAL_DECLARE)) variables.set(name, type);
  }
  const methods = methodsOf(ws);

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
  for (const loop of loops) variables.set(getFieldString(loop, 'VAR'), loopVariableType(loop));
  return {
    variables,
    methods,
    features: currentRobot()?.codegen.features,
    ...(inFunction ? { returnType: returnTypeOf(root) } : {}),
  };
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

function mismatchesOf(
  state: BlocklyBlockState,
  parent: Blockly.Block,
  scope: TypeScope = scopeAt(parent),
): TypeMismatch[] {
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

/** The input that a ternary's branch `inputName` passes its value on to, if it is connected. */
function ternaryOuterInput(
  block: Blockly.Block,
  inputName: string,
): { parent: Blockly.Block; inputName: string } | undefined {
  if (block.type !== 'logic_ternary' || (inputName !== 'THEN' && inputName !== 'ELSE')) {
    return undefined;
  }
  const target = block.outputConnection?.targetConnection;
  const outerName = target?.getParentInput()?.name;
  return target && outerName
    ? { parent: target.getSourceBlock(), inputName: outerName }
    : undefined;
}

/** Whether `child` fits the input `inputName` of `parent` without adding a type mismatch. */
export function fitsInput(
  parent: Blockly.Block,
  inputName: string,
  child: BlocklyBlockState,
): boolean {
  // A ternary's branch is its value, so it must also fit where the ternary is.
  const outer = ternaryOuterInput(parent, inputName);
  if (outer && !fitsInput(outer.parent, outer.inputName, fragment(parent, inputName, child))) {
    return false;
  }
  const before = mismatchesOf(fragment(parent, inputName, undefined), parent);
  const after = mismatchesOf(fragment(parent, inputName, child), parent);
  // Mismatches inside the child are already there, wherever it goes.
  const inChild = blockIds(child);
  inChild.delete(child.id);
  return after.every((m) => inChild.has(m.blockId) || before.some((b) => sameMismatch(m, b)));
}

/** Name of the probe variable; it can't clash with user variables, which can't hold NUL. */
const PROBE_VARIABLE = '\u0000probe';

/** The type the value input `inputName` of `parent` accepts. */
export function expectedInputType(parent: Blockly.Block, inputName: string): ExpectedType {
  // A `VOID` variable fits no input but `ANY`, so the mismatch reported on it names what the
  // input expects; without a mismatch the input takes anything.
  const scope = scopeAt(parent);
  const variables = new Map(scope.variables).set(PROBE_VARIABLE, 'VOID');
  const probe: BlocklyBlockState = {
    type: 'variables_get',
    id: PROBE_VARIABLE,
    fields: { VAR: PROBE_VARIABLE },
  };
  const state = fragment(parent, inputName, probe);
  const mismatch = mismatchesOf(state, parent, { ...scope, variables }).find(
    (m) => m.blockId === PROBE_VARIABLE,
  );
  const expected = mismatch?.expected ?? staticCheck(parent.getInput(inputName)?.connection);
  // Without a filled branch, a ternary's branches take the type of the input it is in.
  const outer = expected === 'ANY' ? ternaryOuterInput(parent, inputName) : undefined;
  return outer ? expectedInputType(outer.parent, outer.inputName) : expected;
}

/** The type of the value of an expression block. */
export function outputType(block: Blockly.Block): NepoDataType {
  const type = expressionType(parseExprBlock(saveBlockState(block, true)), scopeAt(block));
  return type === 'ANY' ? staticCheck(block.outputConnection) : type;
}

/** The type of a connection with a single Blockly check, e.g. of MakeCode blocks, or `ANY`. */
function staticCheck(connection: Blockly.Connection | null | undefined): NepoDataType {
  const check = connection?.getCheck();
  return check?.length === 1 ? normalizeDataType(check[0]) : 'ANY';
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
