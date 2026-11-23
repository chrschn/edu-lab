import { forEachNode } from '../../ast/children.js';
import type { NepoNodeKind, NepoProgram } from '../../ast/nodes.js';

const RADIO_KINDS: ReadonlySet<NepoNodeKind> = new Set([
  'RadioSendStmt',
  'RadioReceiveExpr',
  'RadioSetChannelStmt',
]);

/** Whether the program sends or receives radio messages, so that the radio must be turned on. */
export function usesRadio(program: NepoProgram): boolean {
  let uses = false;
  forEachNode(program, (node) => {
    if (RADIO_KINDS.has(node.kind)) uses = true;
  });
  return uses;
}
