import { forEachNode } from '../../ast/children.js';
import type { NepoProgram } from '../../ast/nodes.js';

/** Whether the program says a text, so that the generated code needs to set a language. */
export function usesSpeech(program: NepoProgram): boolean {
  let speaks = false;
  forEachNode(program, (node) => {
    if (node.kind === 'SayTextActionStmt') speaks = true;
  });
  return speaks;
}
