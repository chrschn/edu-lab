/** The lab's program workspace, for code outside the workspace pane, e.g. the chat. */
import type * as Blockly from 'blockly';

let labWorkspace: Blockly.WorkspaceSvg | null = null;
/** Actions waiting for the program workspace while it isn't mounted. */
let pendingActions: Array<(ws: Blockly.WorkspaceSvg) => void> = [];

/** Sets the program workspace once its program is loaded, or `null` once it is disposed. */
export function setLabWorkspace(ws: Blockly.WorkspaceSvg | null): void {
  labWorkspace = ws;
  if (!ws) return;
  const actions = pendingActions;
  pendingActions = [];
  for (const action of actions) action(ws);
}

/** The program workspace, unlike `Blockly.getMainWorkspace()`, which other workspaces can become. */
export function getLabWorkspace(): Blockly.WorkspaceSvg | null {
  return labWorkspace;
}

/** Runs `action` on the program workspace now, or as soon as it is mounted. */
export function withLabWorkspace(action: (ws: Blockly.WorkspaceSvg) => void): void {
  if (labWorkspace) action(labWorkspace);
  else pendingActions.push(action);
}
