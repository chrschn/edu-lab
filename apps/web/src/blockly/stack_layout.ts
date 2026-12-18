/** Places stacks that a loaded program has no position for, e.g. a restored version's. */
import type { BlocklyWorkspaceState } from '@edulab/core-ast';
import * as Blockly from 'blockly';

/** Space between stacks, in workspace units. */
const GAP = 40;
/** Maximum allowed workspace coordinate magnitude before a stack is re-placed into view. */
const MAX_WORKSPACE_COORD = 20_000;

function needsPlacement(x: number | undefined, y: number | undefined): boolean {
  if (x === undefined && y === undefined) return true;
  const xOk = x === undefined || (Number.isFinite(x) && Math.abs(x) <= MAX_WORKSPACE_COORD);
  const yOk = y === undefined || (Number.isFinite(y) && Math.abs(y) <= MAX_WORKSPACE_COORD);
  return !xOk || !yOk;
}

/** Lays out the stacks of `state` without a valid in-bounds position in a column right of the others. */
export function placeUnplacedStacks(state: BlocklyWorkspaceState, ws: Blockly.Workspace): void {
  if (!(ws instanceof Blockly.WorkspaceSvg)) return;
  const unplaced = new Set(
    state.blocks.blocks.filter((b) => needsPlacement(b.x, b.y)).map((b) => b.id),
  );
  if (unplaced.size === 0) return;
  const placed = ws.getTopBlocks(false).filter((b) => !unplaced.has(b.id));
  // Right of the placed stacks, level with the topmost of them.
  let x = GAP;
  let y = Number.POSITIVE_INFINITY;
  for (const block of placed) {
    const pos = block.getRelativeToSurfaceXY();
    x = Math.max(x, pos.x + block.getHeightWidth().width + 2 * GAP);
    y = Math.min(y, pos.y);
  }
  if (!Number.isFinite(y)) y = GAP;
  for (const id of unplaced) {
    const block = ws.getBlockById(id);
    if (!block) continue;
    block.moveTo(new Blockly.utils.Coordinate(x, y));
    y += block.getHeightWidth().height + GAP;
  }
}
