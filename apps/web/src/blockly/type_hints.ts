/** Type hints of blocks: the data types of empty value inputs and of free outputs. */
import type { ExpectedType } from '@edulab/core-ast';
import * as Blockly from 'blockly';
import { expectedInputType, outputType } from './type_checks.js';

/** A colour class of type hints; types without one (any, simple values) get no hint. */
export type TypeHintKind = 'number' | 'string' | 'boolean' | 'colour' | 'image' | 'array';

/** The type hints of a block, by connection. */
export interface TypeHints {
  output?: TypeHintKind;
  /** Hints of the empty value inputs, by input name. */
  inputs: ReadonlyMap<string, TypeHintKind>;
}

const NO_HINTS: TypeHints = { inputs: new Map() };

/** The hint kind of a type, or `undefined` if it gets no hint. */
export function typeHintKind(type: ExpectedType): TypeHintKind | undefined {
  switch (type) {
    case 'NUMBER':
      return 'number';
    case 'STRING':
      return 'string';
    case 'BOOLEAN':
      return 'boolean';
    case 'COLOUR':
      return 'colour';
    case 'IMAGE':
      return 'image';
    case 'ARRAY':
    case 'ARRAY_NUMBER':
    case 'ARRAY_STRING':
    case 'ARRAY_BOOLEAN':
    case 'ARRAY_COLOUR':
    case 'ARRAY_IMAGE':
    case 'ARRAY_CONNECTION':
      return 'array';
    case 'CONNECTION':
    case 'PRIM':
    case 'VOID':
    case 'ANY':
      return undefined;
  }
}

/** The type hints of the empty value inputs and the free output of `block`. */
export function computeTypeHints(block: Blockly.Block): TypeHints {
  const inputs = new Map<string, TypeHintKind>();
  for (const input of block.inputList) {
    if (input.type !== Blockly.inputs.inputTypes.VALUE || input.connection?.targetConnection) {
      continue;
    }
    const kind = typeHintKind(expectedInputType(block, input.name));
    if (kind) inputs.set(input.name, kind);
  }
  const free = block.outputConnection && !block.outputConnection.targetConnection;
  const output = free ? typeHintKind(outputType(block)) : undefined;
  return output ? { output, inputs } : { inputs };
}

const sameHints = (a: TypeHints, b: TypeHints) =>
  a.output === b.output &&
  a.inputs.size === b.inputs.size &&
  [...a.inputs].every(([name, kind]) => b.inputs.get(name) === kind);

const hintsByBlock = new WeakMap<Blockly.Block, TypeHints>();

/** The type hints of a block of a watched workspace or a flyout; other blocks have none. */
export function typeHintsOf(block: Blockly.Block): TypeHints {
  const cached = hintsByBlock.get(block);
  if (cached || !block.workspace.isFlyout) return cached ?? NO_HINTS;
  // Flyouts create new blocks each time they open, so their hints are computed once.
  const hints = computeTypeHints(block);
  hintsByBlock.set(block, hints);
  return hints;
}

/** Whether an event can change the type of an input or output. */
function changesTypes(evt: Blockly.Events.Abstract): boolean {
  if (evt instanceof Blockly.Events.BlockCreate || evt instanceof Blockly.Events.BlockDelete) {
    return true;
  }
  // Moves that keep the parent are drags on the workspace; connecting changes the parent.
  if (evt instanceof Blockly.Events.BlockMove) {
    return evt.oldParentId !== evt.newParentId || evt.oldInputName !== evt.newInputName;
  }
  // Fields hold variable, item and return types; mutations add inputs; disabled blocks are skipped.
  if (evt instanceof Blockly.Events.BlockChange) {
    return evt.element === 'field' || evt.element === 'mutation' || evt.element === 'disabled';
  }
  return false;
}

/** Recomputes the type hints of all blocks and re-renders the blocks whose hints changed. */
function refreshTypeHints(ws: Blockly.WorkspaceSvg): void {
  for (const block of ws.getAllBlocks(false)) {
    const hints = computeTypeHints(block);
    const previous = hintsByBlock.get(block);
    if (previous && sameHints(previous, hints)) continue;
    hintsByBlock.set(block, hints);
    if (block.rendered) void block.queueRender();
  }
}

/** Keeps the type hints of the blocks in `ws` up to date; returns a function that stops it. */
export function watchTypeHints(ws: Blockly.WorkspaceSvg): () => void {
  let frame: number | undefined;
  const refresh = () => {
    frame = undefined;
    refreshTypeHints(ws);
  };
  // A whole edit, e.g. pasting a stack, fires many events but only needs one refresh.
  const listener = (evt: Blockly.Events.Abstract) => {
    if (frame === undefined && changesTypes(evt)) frame = requestAnimationFrame(refresh);
  };
  ws.addChangeListener(listener);
  refreshTypeHints(ws);
  return () => {
    ws.removeChangeListener(listener);
    if (frame !== undefined) cancelAnimationFrame(frame);
  };
}
