/** The chat's blocks on Blockly workspaces: snippet previews, adding snippets, showing blocks. */
import type { ChatSegment } from '@edulab/protocol';
import * as Blockly from 'blockly';
import { getLabWorkspace } from '../blockly/lab_workspace.js';
import { isOverDeletePanel } from '../blockly/panel_delete_area.js';
import { TYPE_HINT_RENDERER } from '../blockly/type_hint_renderer.js';
import {
  addDeclaration,
  declaredNames,
  GLOBAL_DECLARE,
  REFERENCE_BLOCKS,
  removeDeclaration,
  uniqueName,
} from '../blockly/variable_blocks.js';

export type BlocksSegment = Extract<ChatSegment, { kind: 'blocks' }>;

/** The gap between the stacks of a snippet, in workspace units. */
const STACK_GAP = 24;

function isBlockState(value: unknown): value is Blockly.serialization.blocks.State {
  return (
    typeof value === 'object' && value !== null && 'type' in value && typeof value.type === 'string'
  );
}

/** Puts the stacks below each other from `origin`; returns the top blocks. */
function appendStacks(
  blocks: readonly unknown[],
  ws: Blockly.Workspace,
  origin: Blockly.utils.Coordinate,
): Blockly.Block[] {
  let y = origin.y;
  const states = blocks.flatMap((b) => (isBlockState(b) ? [b] : []));
  return states.map((state) => {
    const block = Blockly.serialization.blocks.append(state, ws, { recordUndo: true });
    block.moveBy(origin.x, y);
    y += (block instanceof Blockly.BlockSvg ? block.getHeightWidth().height : 40) + STACK_GAP;
    return block;
  });
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** A copy of block states whose variable references use the new names in `renames`. */
function renameVariables(value: unknown, renames: ReadonlyMap<string, string>): unknown {
  if (renames.size === 0) return value;
  if (Array.isArray(value)) return value.map((v: unknown) => renameVariables(v, renames));
  if (!isRecord(value)) return value;
  const copy: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(value)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    copy[key] = renameVariables(v, renames);
  }
  const { type, fields } = copy;
  if (typeof type !== 'string' || !REFERENCE_BLOCKS.includes(type) || !isRecord(fields)) {
    return copy;
  }
  const name = fields['VAR'];
  const newName = typeof name === 'string' ? renames.get(name) : undefined;
  if (newName !== undefined) copy['fields'] = { ...fields, VAR: newName };
  return copy;
}

/** Shows a snippet in a small read-only workspace in `host`; returns that workspace. */
export function renderSnippetPreview(
  host: HTMLElement,
  segment: BlocksSegment,
): Blockly.WorkspaceSvg {
  // Injecting makes the new workspace Blockly's main one; the lab's stays main.
  const main = Blockly.getMainWorkspace();
  const ws = Blockly.inject(host, {
    media: `${import.meta.env.BASE_URL}blockly/media/`,
    renderer: TYPE_HINT_RENDERER,
    readOnly: true,
    move: { scrollbars: false, drag: false, wheel: false },
    zoom: { controls: false, wheel: false, startScale: 0.7 },
  });
  Blockly.common.setMainWorkspace(main);
  Blockly.Events.disable();
  try {
    appendStacks(segment.blocks, ws, new Blockly.utils.Coordinate(0, 0));
  } finally {
    Blockly.Events.enable();
  }
  const box = ws.getBlocksBoundingBox();
  const scale = ws.getScale();
  // The host's size follows the snippet, set at runtime as custom properties.
  host.style.setProperty(
    '--edu-chat-snippet-width',
    `${Math.ceil((box.right - box.left) * scale) + 16}px`,
  );
  host.style.setProperty(
    '--edu-chat-snippet-height',
    `${Math.ceil((box.bottom - box.top) * scale) + 16}px`,
  );
  Blockly.svgResize(ws);
  return ws;
}

/** The variables a snippet declared in the program. */
interface Declarations {
  /** The new names of the variables that had to be renamed. */
  renames: Map<string, string>;
  blocks: Blockly.Block[];
}

/** Declares the snippet's variables in the start block, unless the program has them. */
function declareVariables(segment: BlocksSegment, ws: Blockly.Workspace): Declarations {
  const renames = new Map<string, string>();
  const blocks: Blockly.Block[] = [];
  const start = ws.getTopBlocks(false).find((b) => b.type === 'robControls_start');
  if (!start) return { renames, blocks };
  // Names are compared case-insensitively, as everywhere in the lab.
  const globals = new Map(
    ws
      .getAllBlocks(false)
      .filter((b) => b.type === GLOBAL_DECLARE)
      .map((b) => String(b.getFieldValue('VAR')))
      .map((name) => [name.toLowerCase(), name]),
  );
  const taken = declaredNames(ws);
  for (const declaration of segment.declarations) {
    const existing = globals.get(declaration.name.toLowerCase());
    if (existing !== undefined) {
      if (existing !== declaration.name) renames.set(declaration.name, existing);
      continue;
    }
    // A parameter or loop variable of that name is another variable.
    const name = uniqueName(declaration.name, taken);
    if (name !== declaration.name) renames.set(declaration.name, name);
    const block = addDeclaration(start);
    blocks.push(block);
    block.setFieldValue(declaration.type, 'TYPE');
    block.setFieldValue(name, 'VAR');
    const value = renameVariables(declaration.value?.block ?? declaration.value?.shadow, renames);
    const connection = block.getInput('VALUE')?.connection;
    if (isBlockState(value) && connection) {
      connection.targetBlock()?.dispose(false);
      const child = Blockly.serialization.blocks.append(value, ws, { recordUndo: true });
      if (child.outputConnection) connection.connect(child.outputConnection);
    }
    globals.set(name.toLowerCase(), name);
    taken.push(name);
  }
  return { renames, blocks };
}

/** The snippet's stacks, with the variables renamed as declared. */
function snippetStacks(segment: BlocksSegment, renames: ReadonlyMap<string, string>): unknown[] {
  const blocks = renameVariables(segment.blocks, renames);
  return Array.isArray(blocks) ? blocks : [];
}

/** Adds a snippet to the program workspace at a screen point, or at the visible top left. */
export function addSnippetToWorkspace(
  segment: BlocksSegment,
  ws: Blockly.WorkspaceSvg,
  screenPoint?: { x: number; y: number },
): void {
  const origin = screenPoint
    ? Blockly.utils.svgMath.screenToWsCoordinates(
        ws,
        new Blockly.utils.Coordinate(screenPoint.x, screenPoint.y),
      )
    : (() => {
        const metrics = ws.getMetricsManager().getViewMetrics(true);
        return new Blockly.utils.Coordinate(metrics.left + 40, metrics.top + 40);
      })();
  // One undo step for the declarations and the blocks.
  Blockly.Events.setGroup(true);
  try {
    const { renames } = declareVariables(segment, ws);
    const [first] = appendStacks(snippetStacks(segment, renames), ws, origin);
    if (first instanceof Blockly.BlockSvg) first.select();
  } finally {
    Blockly.Events.setGroup(false);
  }
}

/** Selects a program's block and scrolls it into view; false if it is gone. */
export function showWorkspaceBlock(ws: Blockly.WorkspaceSvg, blockId: string): boolean {
  const block = ws.getBlockById(blockId);
  if (!(block instanceof Blockly.BlockSvg)) return false;
  ws.centerOnBlock(blockId);
  block.select();
  return true;
}

/**
 * Adds the snippet stack under the pointer to the program and starts Blockly's drag of it, grabbed
 * where the pointer went down on the preview.
 */
function startSnippetDrag(
  segment: BlocksSegment,
  preview: Blockly.WorkspaceSvg,
  down: PointerEvent,
): void {
  const ws = getLabWorkspace();
  const point = new Blockly.utils.Coordinate(down.clientX, down.clientY);
  const previewPoint = Blockly.utils.svgMath.screenToWsCoordinates(preview, point);
  // The preview has the stacks from top to bottom, in the order of the snippet.
  const previewStacks = preview.getTopBlocks(true);
  const index = previewStacks.findIndex((b) =>
    b.getBoundingRectangle().contains(previewPoint.x, previewPoint.y),
  );
  const previewBlock = previewStacks[index];
  if (!ws || !previewBlock) return;
  const grab = Blockly.utils.Coordinate.difference(
    previewPoint,
    previewBlock.getRelativeToSurfaceXY(),
  );
  const origin = Blockly.utils.Coordinate.difference(
    Blockly.utils.svgMath.screenToWsCoordinates(ws, point),
    grab,
  );
  // The declarations, the blocks, their drag and their removal are one undo step.
  Blockly.Events.setGroup(true);
  const group = Blockly.Events.getGroup();
  const declarations = declareVariables(segment, ws);
  const state = snippetStacks(segment, declarations.renames).filter(isBlockState)[index];
  const [block] = appendStacks(state ? [state] : [], ws, origin);
  const gesture = block instanceof Blockly.BlockSvg ? ws.getGesture(down) : null;
  if (!(block instanceof Blockly.BlockSvg) || !gesture) {
    block?.dispose(false);
    declarations.blocks.forEach(removeDeclaration);
    Blockly.Events.setGroup(false);
    return;
  }
  // As if the pointer went down on the new block, which the gesture drags once it moves on.
  Blockly.Touch.checkTouchIdentifier(down);
  gesture.handleBlockStart(down, block);
  gesture.handleWsStart(down, ws);

  // Runs after the gesture's own handler, which drops the block or deletes it.
  const end = (e: PointerEvent): void => {
    document.removeEventListener('pointerup', end);
    Blockly.Events.setGroup(group);
    try {
      // Released before the drag began, it would stay hidden behind the chat.
      if (block.isDeadOrDying() || isOverDeletePanel(e)) {
        if (!block.isDeadOrDying()) block.dispose(false);
        declarations.blocks.forEach(removeDeclaration);
      }
    } finally {
      // The block snaps to the grid after its next render, which belongs to the same undo step.
      void Blockly.renderManagement
        .finishQueuedRenders()
        .then(() => Blockly.Events.setGroup(false));
    }
  };
  document.addEventListener('pointerup', end);
}

/** Lets the preview's blocks be dragged into the program; returns the disposer. */
export function watchSnippetDrag(
  target: HTMLElement,
  segment: BlocksSegment,
  preview: Blockly.WorkspaceSvg,
): () => void {
  let down: PointerEvent | undefined;
  const stop = (): void => {
    down = undefined;
    document.removeEventListener('pointermove', onMove);
    document.removeEventListener('pointerup', stop);
  };
  // The blocks are added only once the pointer moves, so a click adds nothing.
  const onMove = (e: PointerEvent): void => {
    if (!down || e.pointerId !== down.pointerId) return;
    const moved = Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY);
    if (moved <= Blockly.config.dragRadius) return;
    const start = down;
    stop();
    startSnippetDrag(segment, preview, start);
  };
  const onDown = (e: PointerEvent): void => {
    if (!e.isPrimary || e.button !== 0) return;
    // No text selection while dragging.
    e.preventDefault();
    stop();
    down = e;
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', stop);
  };
  target.addEventListener('pointerdown', onDown);
  return () => {
    stop();
    target.removeEventListener('pointerdown', onDown);
  };
}
