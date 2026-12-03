/** Places stacks that a loaded program has no position for, e.g. a restored version's. */
import type { BlocklyWorkspaceState } from '@edulab/core-ast';
import * as Blockly from 'blockly';

/** Space between stacks, in workspace units. */
const GAP = 40;

/** Lays out the stacks of `state` without a position in a column right of the others. */
export function placeUnplacedStacks(state: BlocklyWorkspaceState, ws: Blockly.Workspace): void {
  if (!(ws instanceof Blockly.WorkspaceSvg)) return;
  const unplaced = new Set(
    state.blocks.blocks.filter((b) => b.x === undefined && b.y === undefined).map((b) => b.id),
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
