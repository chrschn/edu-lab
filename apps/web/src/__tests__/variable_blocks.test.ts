import { parseBlocklyWorkspaceToAst } from '@edulab/core-ast';
import * as Blockly from 'blockly';
import { beforeAll, describe, expect, it } from 'vitest';
import { registerNepoBlocks } from '../blockly/nepo_blocks.js';
import {
  addDeclaration,
  removeDeclaration,
  unusedLoopVariable,
  variablesFlyout,
} from '../blockly/variable_blocks.js';
import { getFieldString, saveWorkspaceState } from '../blockly/blockly_typing.js';
import { defined } from './test_helpers.js';

/** Fires queued Blockly events, including those queued by `onchange` handlers. */
const flushEvents = async () => {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setTimeout(resolve, 0));
};

const declarationNames = (container: Blockly.Block) => {
  const names: string[] = [];
  for (let b = container.getInputTargetBlock('ST'); b; b = b.getNextBlock()) {
    names.push(getFieldString(b, 'VAR'));
  }
  return names;
};

const toAst = (ws: Blockly.Workspace) => parseBlocklyWorkspaceToAst(saveWorkspaceState(ws));

function createWorkspace() {
  const ws = new Blockly.Workspace();
  const start = Blockly.serialization.blocks.append({ type: 'robControls_start' }, ws);
  const func = Blockly.serialization.blocks.append({ type: 'robProcedures_defnoreturn' }, ws);
  return { ws, start, func };
}

/** Appends a statement to the start block's program. */
function appendToProgram(start: Blockly.Block, state: Blockly.serialization.blocks.State) {
  const block = Blockly.serialization.blocks.append(state, start.workspace);
  defined(start.nextConnection).connect(defined(block.previousConnection));
  return block;
}

describe('variable declarations', () => {
  beforeAll(() => registerNepoBlocks());

  it('declares unique global variables and parameters with the + field', () => {
    const { ws, start, func } = createWorkspace();
    expect(start.getInput('ST')).toBeNull();

    addDeclaration(start);
    addDeclaration(start);
    addDeclaration(func);
    expect(declarationNames(start)).toEqual(['item', 'item2']);
    expect(declarationNames(func)).toEqual(['x']);
    expect(start.saveExtraState?.()).toEqual({ declare: true });

    const ast = toAst(ws);
    expect(ast.globalVariables.map((v) => [v.name, v.varType, v.value?.kind])).toEqual([
      ['item', 'NUMBER', 'NumConst'],
      ['item2', 'NUMBER', 'NumConst'],
    ]);
    expect(ast.methods[0]?.parameters).toEqual([{ name: 'x', paramType: 'NUMBER' }]);
  });

  it('accepts only matching declarations in the declaration lists', () => {
    const { ws, start, func } = createWorkspace();
    const global = addDeclaration(start);
    const local = addDeclaration(func);
    const checker = ws.connectionChecker;
    const statement = ws.newBlock('robActions_display_clear');
    const canConnect = (a: Blockly.Connection, b: Blockly.Connection) =>
      checker.canConnect(a, b, false);

    const startList = defined(start.getInput('ST')?.connection);
    const funcList = defined(func.getInput('ST')?.connection);
    const startNext = defined(start.nextConnection);
    const statementTop = defined(statement.previousConnection);
    expect(canConnect(startList, statementTop)).toBe(false);
    expect(canConnect(defined(global.nextConnection), statementTop)).toBe(false);
    expect(canConnect(funcList, statementTop)).toBe(false);
    expect(canConnect(defined(local.nextConnection), statementTop)).toBe(false);
    expect(canConnect(startList, defined(local.previousConnection))).toBe(false);
    expect(canConnect(funcList, defined(global.previousConnection))).toBe(false);
    // Declarations do not leave their list either.
    expect(canConnect(startNext, defined(global.previousConnection))).toBe(false);
    // Ordinary statements are unaffected.
    expect(canConnect(startNext, statementTop)).toBe(true);
  });

  it('offers a setter and a getter per declared variable in the flyout', () => {
    const { ws, start, func } = createWorkspace();
    expect(variablesFlyout(ws)).toEqual([expect.objectContaining({ kind: 'label' })]);

    addDeclaration(func);
    addDeclaration(start);
    expect(
      (variablesFlyout(ws) as Blockly.serialization.blocks.State[]).map((b) => [
        b.type,
        b.fields?.VAR as unknown,
      ]),
    ).toEqual([
      ['variables_set', 'item'],
      ['variables_get', 'item'],
      ['variables_set', 'x'],
      ['variables_get', 'x'],
    ]);
  });

  it('offers the variables visible at a getter or setter in its dropdown', () => {
    const { ws, start, func } = createWorkspace();
    addDeclaration(start);
    addDeclaration(func);
    const options = (block: Blockly.Block) => {
      const field = block.getField('VAR');
      if (!(field instanceof Blockly.FieldDropdown)) throw new Error('VAR is not a dropdown');
      return field.getOptions().map((option) => option[1]);
    };

    const setterIn = (parent: Blockly.Block, input: string) => {
      const setter = Blockly.serialization.blocks.append({ type: 'variables_set' }, ws);
      const previous = setter.previousConnection;
      if (previous) parent.getInput(input)?.connection?.connect(previous);
      return setter;
    };

    const loop = appendToProgram(start, { type: 'robControls_for', fields: { VAR: 'i' } });
    expect(options(setterIn(loop, 'DO'))).toEqual(['', 'item', 'i']);
    expect(options(setterIn(func, 'STACK'))).toEqual(['', 'item', 'x']);

    // A loose block may be moved anywhere; one referring to an unknown variable keeps it.
    const loose = Blockly.serialization.blocks.append(
      { type: 'variables_get', fields: { VAR: 'gone' } },
      ws,
    );
    expect(options(loose)).toEqual(['item', 'x', 'i', 'gone']);
    expect(loose.getFieldValue('VAR')).toBe('gone');
  });

  it('chooses the first visible variable, or none while there is none', async () => {
    const { ws, start } = createWorkspace();
    const change = appendToProgram(start, { type: 'math_change' });
    const field = change.getField('VAR');
    if (!(field instanceof Blockly.FieldDropdown)) throw new Error('VAR is not a dropdown');
    await flushEvents();
    expect(field.getValue()).toBe('');
    expect(field.getOptions()).toEqual([['', '']]);
    expect(toAst(ws).mainStatements[0]).toMatchObject({ kind: 'MathChangeStmt', varName: '' });

    const append = appendToProgram(start, { type: 'robText_append' });
    // A loose block may still be dropped where the variable is not visible.
    const loose = Blockly.serialization.blocks.append({ type: 'math_change' }, ws);
    await flushEvents();
    expect(append.getFieldValue('VAR')).toBe('');
    addDeclaration(start);
    await flushEvents();
    // Only the change block takes the new Number variable.
    expect([change.getFieldValue('VAR'), append.getFieldValue('VAR')]).toEqual(['item', '']);
    expect(field.getOptions()).toEqual([['item', 'item']]);
    expect(loose.getFieldValue('VAR')).toBe('');

    // One undo removes the declaration and the choice of its variable.
    ws.undo(false);
    await flushEvents();
    expect(start.getInputTargetBlock('ST')).toBeNull();
    expect(change.getFieldValue('VAR')).toBe('');
  });

  it('chooses only variables of the type a change or append block needs', async () => {
    const { start } = createWorkspace();
    const change = appendToProgram(start, { type: 'math_change' });
    const append = appendToProgram(start, { type: 'robText_append' });
    const text = addDeclaration(start);
    text.setFieldValue('String', 'TYPE');
    await flushEvents();
    expect([change.getFieldValue('VAR'), append.getFieldValue('VAR')]).toEqual(['', 'item']);
  });

  it('changes and appends to a variable chosen by name, which follows renames', async () => {
    const { ws, start } = createWorkspace();
    const item = addDeclaration(start);
    const append = appendToProgram(start, {
      type: 'robText_append',
      fields: { VAR: 'item' },
      inputs: { TEXT: { shadow: { type: 'text', fields: { TEXT: '!' } } } },
    });
    const change = appendToProgram(start, {
      type: 'math_change',
      fields: { VAR: 'item' },
      inputs: { DELTA: { shadow: { type: 'math_number', fields: { NUM: 2 } } } },
    });
    for (const block of [change, append]) {
      expect(block.getField('VAR')).toBeInstanceOf(Blockly.FieldDropdown);
    }
    await flushEvents();

    item.setFieldValue('speed', 'VAR');
    await flushEvents();
    expect([change.getFieldValue('VAR'), append.getFieldValue('VAR')]).toEqual(['speed', 'speed']);
    expect(toAst(ws).mainStatements).toMatchObject([
      { kind: 'MathChangeStmt', varName: 'speed', delta: { kind: 'NumConst' } },
      { kind: 'TextAppendStmt', varName: 'speed' },
    ]);
  });

  it('renames references and keeps names unique', async () => {
    const { ws, start } = createWorkspace();
    const item = addDeclaration(start);
    const other = addDeclaration(start);
    appendToProgram(start, {
      type: 'variables_set',
      fields: { VAR: 'item' },
      inputs: { VALUE: { block: { type: 'variables_get', fields: { VAR: 'item2' } } } },
    });
    await flushEvents();

    item.setFieldValue('speed', 'VAR');
    await flushEvents();
    expect(ws.getBlocksByType('variables_set', false)[0].getFieldValue('VAR')).toBe('speed');

    // Taking the name of another variable makes it unique and leaves the other's references alone.
    item.setFieldValue('item2', 'VAR');
    await flushEvents();
    expect(item.getFieldValue('VAR')).toBe('item3');
    expect(other.getFieldValue('VAR')).toBe('item2');
    expect(ws.getBlocksByType('variables_set', false)[0].getFieldValue('VAR')).toBe('item3');
    expect(ws.getBlocksByType('variables_get', false)[0].getFieldValue('VAR')).toBe('item2');
  });

  it('removes a declaration with its getters and setters, undoable in one step', async () => {
    const { ws, start } = createWorkspace();
    addDeclaration(start);
    await flushEvents();
    const item = defined(start.getInputTargetBlock('ST'));
    appendToProgram(start, { type: 'variables_set', fields: { VAR: 'item' } });
    const change = appendToProgram(start, { type: 'math_change', fields: { VAR: 'item' } });
    const append = appendToProgram(start, { type: 'robText_append', fields: { VAR: 'item' } });
    await flushEvents();
    ws.clearUndo();

    removeDeclaration(item);
    await flushEvents();
    expect(start.getInput('ST')).toBeNull();
    expect(ws.getBlocksByType('variables_set', false)).toHaveLength(0);
    expect(toAst(ws).globalVariables).toHaveLength(0);
    // Change and append blocks stay with their variable, which validation reports as undeclared.
    for (const block of [change, append]) {
      expect(block.isDisposed()).toBe(false);
      expect(block.getFieldValue('VAR')).toBe('item');
    }

    ws.undo(false);
    await flushEvents();
    expect(declarationNames(start)).toEqual(['item']);
    expect(ws.getBlocksByType('variables_set', false)).toHaveLength(1);
  });

  it('replaces the initial value when the type of a global variable changes', async () => {
    const { start } = createWorkspace();
    const item = addDeclaration(start);
    await flushEvents();

    item.setFieldValue('String', 'TYPE');
    await flushEvents();
    expect(item.getInputTargetBlock('VALUE')?.type).toBe('text');

    item.setFieldValue('Image', 'TYPE');
    await flushEvents();
    expect(item.getInputTargetBlock('VALUE')?.type).toBe('mbedImage_image');
    expect(toAst(item.workspace).globalVariables[0]).toMatchObject({
      varType: 'IMAGE',
      value: { kind: 'ImageConst' },
    });
  });

  it('starts a variable of a list type with items of that type, until something is plugged in', async () => {
    const { start } = createWorkspace();
    const item = addDeclaration(start);
    await flushEvents();
    const items = () => {
      const list = item.getInputTargetBlock('VALUE');
      return [list?.getInputTargetBlock('ADD0'), list?.getInputTargetBlock('ADD1')];
    };

    item.setFieldValue('Array_Image', 'TYPE');
    await flushEvents();
    expect(items().map((b) => b?.isShadow() && b.type)).toEqual([
      'mbedImage_image',
      'mbedImage_image',
    ]);

    // A list with only its default items is still a default, replaced on the next type change.
    item.setFieldValue('Array_String', 'TYPE');
    await flushEvents();
    expect(items().map((b) => b?.isShadow() && b.type)).toEqual(['text', 'text']);

    const list = item.getInputTargetBlock('VALUE');
    const plugged = Blockly.serialization.blocks.append({ type: 'text' }, item.workspace);
    list?.getInput('ADD0')?.connection?.connect(defined(plugged.outputConnection));
    item.setFieldValue('Number', 'TYPE');
    await flushEvents();
    expect(item.getInputTargetBlock('VALUE')).toBe(list);
  });

  it('names an added counting loop i, j, k, …, then i2, unless the name is unused', async () => {
    const { ws, start } = createWorkspace();
    const global = addDeclaration(start);
    await flushEvents();
    global.setFieldValue('I', 'VAR');
    await flushEvents();
    const countLoop = (
      name: string,
      recordUndo: boolean,
      body?: Blockly.serialization.blocks.State,
    ) =>
      Blockly.serialization.blocks.append(
        {
          type: 'robControls_for',
          fields: { VAR: name },
          ...(body ? { inputs: { DO: { block: body } } } : {}),
        },
        ws,
        { recordUndo },
      );

    // Names are compared ignoring case, as for other variables.
    const first = countLoop('i', true);
    await flushEvents();
    expect(getFieldString(first, 'VAR')).toBe('j');

    // A pasted loop keeps using its own variable inside.
    const pasted = countLoop('j', true, {
      type: 'variables_set',
      fields: { VAR: 'j' },
      inputs: { VALUE: { block: { type: 'variables_get', fields: { VAR: 'j' } } } },
    });
    await flushEvents();
    expect(getFieldString(pasted, 'VAR')).toBe('k');
    const set = pasted.getInputTargetBlock('DO');
    expect(
      [set, set?.getInputTargetBlock('VALUE')].map((b) => b && getFieldString(b, 'VAR')),
    ).toEqual(['k', 'k']);

    // An unused name stays, and loading a program keeps its names.
    const unused = countLoop('counter', true);
    const loaded = countLoop('i', false);
    await flushEvents();
    expect([unused, loaded].map((b) => getFieldString(b, 'VAR'))).toEqual(['counter', 'i']);

    expect(unusedLoopVariable([...'ijklmnopqrstuvwxyz'])).toBe('i2');
    expect(unusedLoopVariable([...'ijklmnopqrstuvwxyz', 'i2', 'I3'])).toBe('i4');
  });

  it('restores declarations from imported legacy programs', () => {
    const ws = new Blockly.Workspace();
    Blockly.serialization.blocks.append(
      {
        type: 'robControls_start',
        extraState: { declare: 'true' },
        inputs: {
          ST: {
            block: {
              type: 'robGlobalVariables_declare',
              extraState: { next: 'false', declaration_type: 'Image' },
              fields: { VAR: 'smiley', TYPE: 'Image' },
            },
          },
        },
      },
      ws,
    );
    const ast = toAst(ws);
    expect(ast.globalVariables.map((v) => [v.name, v.varType])).toEqual([['smiley', 'IMAGE']]);
  });
});
