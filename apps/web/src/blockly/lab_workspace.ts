/** The lab's program workspace, for code outside the workspace pane, e.g. the chat. */
import type * as Blockly from 'blockly';

let labWorkspace: Blockly.WorkspaceSvg | null = null;

/** Sets the program workspace; `null` once it is disposed. */
export function setLabWorkspace(ws: Blockly.WorkspaceSvg | null): void {
  labWorkspace = ws;
}

/** The program workspace, unlike `Blockly.getMainWorkspace()`, which other workspaces can become. */
export function getLabWorkspace(): Blockly.WorkspaceSvg | null {
  return labWorkspace;
}
