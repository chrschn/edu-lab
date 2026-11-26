/** The variables and functions of a program, which DSL snippets may use. */
import type { BlocklyWorkspaceState } from '../parser/block_state.js';
import { getFieldString, getInputBlock, isBlockDisabled } from '../parser/block_state.js';
import {
  DEF_NO_RETURN,
  DEF_RETURN,
  GLOBAL_DECLARE,
  LOCAL_DECLARE,
  START_TYPE,
} from './dsl_syntax.js';
import type { DslFunction, DslVariable } from './parser.js';

/** The global variables and the function signatures of a program. */
export function dslProgramSymbols(workspace: BlocklyWorkspaceState): {
  variables: DslVariable[];
  functions: DslFunction[];
} {
  const variables: DslVariable[] = [];
  const functions: DslFunction[] = [];
  for (const top of workspace.blocks.blocks) {
    if (isBlockDisabled(top)) continue;
    if (top.type === START_TYPE) {
      for (let b = getInputBlock(top, 'ST'); b; b = b.next?.block) {
        if (b.type === GLOBAL_DECLARE) {
          variables.push({ name: getFieldString(b, 'VAR'), type: getFieldString(b, 'TYPE') });
        }
      }
    } else if (top.type === DEF_NO_RETURN || top.type === DEF_RETURN) {
      const params: DslVariable[] = [];
      for (let b = getInputBlock(top, 'ST'); b; b = b.next?.block) {
        if (b.type === LOCAL_DECLARE) {
          params.push({ name: getFieldString(b, 'VAR'), type: getFieldString(b, 'TYPE') });
        }
      }
      functions.push({
        name: getFieldString(top, 'NAME'),
        params,
        ...(top.type === DEF_RETURN && { returnType: getFieldString(top, 'TYPE') }),
      });
    }
  }
  return { variables, functions };
}
