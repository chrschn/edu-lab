/** The chat's blocks on Blockly workspaces: snippet previews, adding snippets, showing blocks. */
import type { ChatSegment } from '@edulab/protocol';
import * as Blockly from 'blockly';
import { getLabWorkspace } from '../blockly/lab_workspace.js';
import { TYPE_HINT_RENDERER } from '../blockly/type_hint_renderer.js';
import { addDeclaration } from '../blockly/variable_blocks.js';

export type BlocksSegment = Extract<ChatSegment, { kind: 'blocks' }>;

/** The gap between the stacks of a snippet, in workspace units. */
const STACK_GAP = 24;

function isBlockState(value: unknown): value is Blockly.serialization.blocks.State {
  return (
    typeof value === 'object' && value !== null && 'type' in value && typeof value.type === 'string'
  );
}

/** Puts the snippet's stacks below each other from `origin`; returns the top blocks. */
function appendStacks(
  segment: BlocksSegment,
  ws: Blockly.Workspace,
  origin: Blockly.utils.Coordinate,
): Blockly.Block[] {
  let y = origin.y;
  const states = segment.blocks.flatMap((b) => (isBlockState(b) ? [b] : []));
  return states.map((state) => {
    const block = Blockly.serialization.blocks.append(state, ws);
    block.moveBy(origin.x, y);
    y += (block instanceof Blockly.BlockSvg ? block.getHeightWidth().height : 40) + STACK_GAP;
    return block;
  });
}

/** Shows a snippet in a small read-only workspace in `host`; returns its disposer. */
export function renderSnippetPreview(host: HTMLElement, segment: BlocksSegment): () => void {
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
    appendStacks(segment, ws, new Blockly.utils.Coordinate(0, 0));
  } finally {
    Blockly.Events.enable();
  }
  const box = ws.getBlocksBoundingBox();
  const scale = ws.getScale();
  // The host's height follows the snippet, set at runtime as a custom property.
  host.style.setProperty(
    '--edu-chat-snippet-height',
    `${Math.ceil((box.bottom - box.top) * scale) + 16}px`,
  );
  Blockly.svgResize(ws);
  return () => ws.dispose();
}

/** Declares the snippet's variables in the start block, if the program doesn't have them. */
function declareVariables(segment: BlocksSegment, ws: Blockly.Workspace): void {
  const start = ws.getTopBlocks(false).find((b) => b.type === 'robControls_start');
  if (!start) return;
  const declared = new Set(
    ws
      .getAllBlocks(false)
      .filter((b) => b.type === 'robGlobalVariables_declare')
      .map((b) => String(b.getFieldValue('VAR'))),
  );
  for (const declaration of segment.declarations) {
    if (declared.has(declaration.name)) continue;
    const block = addDeclaration(start);
    block.setFieldValue(declaration.type, 'TYPE');
    block.setFieldValue(declaration.name, 'VAR');
    const value = declaration.value?.block ?? declaration.value?.shadow;
    const connection = block.getInput('VALUE')?.connection;
    if (isBlockState(value) && connection) {
      connection.targetBlock()?.dispose(false);
      const child = Blockly.serialization.blocks.append(value, ws);
      if (child.outputConnection) connection.connect(child.outputConnection);
    }
    declared.add(declaration.name);
  }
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
    declareVariables(segment, ws);
    const [first] = appendStacks(segment, ws, origin);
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

/** The snippet being dragged from the chat onto the workspace. */
let draggedSnippet: BlocksSegment | undefined;

function onDragOver(e: DragEvent): void {
  if (!draggedSnippet) return;
  e.preventDefault();
  if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
}

function onDrop(e: DragEvent): void {
  if (!draggedSnippet) return;
  const ws = getLabWorkspace();
  if (!ws) return;
  e.preventDefault();
  addSnippetToWorkspace(draggedSnippet, ws, { x: e.clientX, y: e.clientY });
  draggedSnippet = undefined;
}

/** Starts dragging a snippet: the main workspace takes it where it is dropped. */
export function startSnippetDrag(segment: BlocksSegment, e: DragEvent): void {
  draggedSnippet = segment;
  e.dataTransfer?.setData('text/plain', '');
  if (e.dataTransfer) e.dataTransfer.effectAllowed = 'copy';
  const target = getLabWorkspace()?.getInjectionDiv();
  if (!(target instanceof HTMLElement)) return;
  target.addEventListener('dragover', onDragOver);
  target.addEventListener('drop', onDrop);
  const end = () => {
    draggedSnippet = undefined;
    target.removeEventListener('dragover', onDragOver);
    target.removeEventListener('drop', onDrop);
    window.removeEventListener('dragend', end, true);
  };
  window.addEventListener('dragend', end, true);
}
