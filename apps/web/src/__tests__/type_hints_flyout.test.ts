// @vitest-environment jsdom
import * as Blockly from 'blockly';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { getFieldString } from '../blockly/blockly_typing.js';
import { registerNepoBlocks } from '../blockly/nepo_blocks.js';
import { typeHintsOf } from '../blockly/type_hints.js';
import { addDeclaration } from '../blockly/variable_blocks.js';

let ws: Blockly.WorkspaceSvg | undefined;

/** A rendered workspace with a flyout, and a program declaring `x` with the given types. */
function workspaceDeclaring(globalType: string, localType?: string) {
  const div = document.createElement('div');
  document.body.append(div);
  ws = Blockly.inject(div, { toolbox: { kind: 'flyoutToolbox', contents: [] } });
  const start = Blockly.serialization.blocks.append({ type: 'robControls_start' }, ws);
  const func = Blockly.serialization.blocks.append({ type: 'robProcedures_defnoreturn' }, ws);
  const declare = (container: Blockly.Block, type: string) => {
    const declaration = addDeclaration(container);
    declaration.setFieldValue('x', 'VAR');
    declaration.setFieldValue(type, 'TYPE');
    return getFieldString(declaration, 'VAR');
  };
  const names = [declare(start, globalType), ...(localType ? [declare(func, localType)] : [])];
  return { ws, names };
}

/** The output hint of a getter of `name` in the flyout of `ws`. */
function flyoutGetterHint(target: Blockly.WorkspaceSvg, name: string) {
  const flyout = target.getFlyout();
  flyout?.show([{ kind: 'block', type: 'variables_get', fields: { VAR: name } }]);
  const [getter] = flyout?.getWorkspace().getTopBlocks(false) ?? [];
  return getter && typeHintsOf(getter).output;
}

describe('type hints in the flyout', () => {
  beforeAll(() => {
    registerNepoBlocks();
    // jsdom has no canvas, which Blockly measures texts with.
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
      value: () => ({ font: '', measureText: () => ({ width: 10 }) }),
    });
  });
  afterEach(() => ws?.dispose());

  it('gives a getter the type its variable is declared with in the workspace', () => {
    const { ws, names } = workspaceDeclaring('String');
    expect(names).toEqual(['x']);
    expect(flyoutGetterHint(ws, 'x')).toBe('string');
  });

  it('gives no hint to a name declared with several types', () => {
    const { ws, names } = workspaceDeclaring('String', 'Number');
    expect(names).toEqual(['x', 'x']);
    expect(flyoutGetterHint(ws, 'x')).toBeUndefined();
  });
});
