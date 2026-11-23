import { forEachNode } from '../../ast/children.js';
import type { NepoNodeKind, NepoProgram } from '../../ast/nodes.js';

const RADIO_KINDS: ReadonlySet<NepoNodeKind> = new Set([
  'RadioSendStmt',
  'RadioReceiveExpr',
  'RadioRssiExpr',
  'RadioSetChannelStmt',
]);

/** Whether the program uses the radio, so that it must be turned on. */
export function usesRadio(program: NepoProgram): boolean {
  let uses = false;
  forEachNode(program, (node) => {
    if (RADIO_KINDS.has(node.kind)) uses = true;
  });
  return uses;
}

/** Whether the program reads the signal strength of radio messages. */
export function usesRadioRssi(program: NepoProgram): boolean {
  let uses = false;
  forEachNode(program, (node) => {
    if (node.kind === 'RadioRssiExpr') uses = true;
  });
  return uses;
}
