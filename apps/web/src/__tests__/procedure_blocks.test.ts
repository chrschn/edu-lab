import { generateStackMachineBytecode, parseBlocklyWorkspaceToAst } from '@edulab/core-ast';
import { getRequiredPlatformManifest } from '@edulab/platforms';
import { StackMachineInterpreter } from '@edulab/simulator';
import * as Blockly from 'blockly';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { registerNepoBlocks } from '../blockly/nepo_blocks.js';
import { functionsFlyout, setFunctionToolboxBlocks } from '../blockly/procedure_blocks.js';
import {
  addDeclaration,
  removeDeclaration,
  setBlocklyDataTypeSource,
} from '../blockly/variable_blocks.js';
import { getFieldString, saveWorkspaceState } from '../blockly/blockly_typing.js';
import { defined } from './test_helpers.js';

/** Fires queued Blockly events, including those queued by `onchange` handlers. */
const flushEvents = async () => {
  for (let i = 0; i < 3; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};

const argLabels = (call: Blockly.Block) =>
  call.inputList.filter((i) => i.name.startsWith('ARG')).map((i) => i.fieldRow[0].getText());

const toAst = (ws: Blockly.Workspace) => parseBlocklyWorkspaceToAst(saveWorkspaceState(ws));

/** A start block calling a function definition (created from the flyout entry). */
async function createProgram(defType = 'robProcedures_defnoreturn') {
  const ws = new Blockly.Workspace();
  const start = Blockly.serialization.blocks.append({ type: 'robControls_start' }, ws);
  const def = Blockly.serialization.blocks.append({ type: defType }, ws);
  await flushEvents();
  const addCall = () => {
    const entry = functionsFlyout(ws).find(
      (b) =>
        'extraState' in b &&
        (b.extraState as { name?: string } | undefined)?.name === getFieldString(def, 'NAME'),
    ) as Blockly.serialization.blocks.State;
    const call = Blockly.serialization.blocks.append(entry, ws);
    if (call.previousConnection) start.nextConnection?.connect(call.previousConnection);
    return call;
  };
  return { ws, start, def, addCall };
}

describe('function calls', () => {
  beforeAll(() => {
    registerNepoBlocks();
    setFunctionToolboxBlocks([{ kind: 'block', type: 'robProcedures_defnoreturn' }]);
  });

  it('offers a call per defined function in the flyout', async () => {
    const { ws, def } = await createProgram('robProcedures_defreturn');
    addDeclaration(def);
    expect(functionsFlyout(ws)).toEqual([
      { kind: 'block', type: 'robProcedures_defnoreturn', gap: 24 },
      {
        kind: 'block',
        type: 'robProcedures_callreturn',
        extraState: {
          name: 'doSomething',
          args: [{ name: 'x', type: 'Number' }],
          output_type: 'Number',
        },
      },
    ]);
  });

  it('follows added, renamed, and removed parameters, keeping arguments connected', async () => {
    const { ws, def, addCall } = await createProgram();
    const x = addDeclaration(def);
    const y = addDeclaration(def);
    const call = addCall();
    const argY = Blockly.serialization.blocks.append(
      { type: 'math_number', fields: { NUM: 2 } },
      ws,
    );
    defined(call.getInput('ARG1')?.connection).connect(defined(argY.outputConnection));
    await flushEvents();

    y.setFieldValue('speed', 'VAR');
    await flushEvents();
    expect(argLabels(call)).toEqual(['x', 'speed']);
    expect(call.getInputTargetBlock('ARG1')).toBe(argY);

    addDeclaration(def);
    await flushEvents();
    expect(argLabels(call)).toEqual(['x', 'speed', 'x2']);
    expect(call.getInputTargetBlock('ARG1')).toBe(argY);

    removeDeclaration(x);
    await flushEvents();
    expect(argLabels(call)).toEqual(['speed', 'x2']);
    expect(call.getInputTargetBlock('ARG0')).toBe(argY);

    const ast = toAst(ws);
    expect(ast.mainStatements[0]).toMatchObject({
      kind: 'MethodCallVoidStmt',
      name: 'doSomething',
    });
    // One argument per parameter; the empty one is a placeholder.
    expect(ast.mainStatements[0]).toMatchObject({
      args: [expect.anything(), { kind: 'NumConst', meta: { blockId: 'synthetic-num' } }],
    });
  });

  it('renames calls with their function and keeps function names unique', async () => {
    const { ws, def, addCall } = await createProgram();
    const call = addCall();
    // Like a block dragged from the flyout or pasted.
    const other = Blockly.serialization.blocks.append({ type: 'robProcedures_defnoreturn' }, ws, {
      recordUndo: true,
    });
    await flushEvents();
    expect(other.getFieldValue('NAME')).toBe('doSomething2');

    def.setFieldValue('drive', 'NAME');
    await flushEvents();
    expect(call.getFieldValue('NAME')).toBe('drive');
    expect(call.saveExtraState?.()).toMatchObject({ name: 'drive' });
  });

  it('deletes the calls of a deleted function, undoable in one step', async () => {
    const { ws, def, addCall } = await createProgram();
    addCall();
    await flushEvents();
    ws.clearUndo();

    Blockly.Events.setGroup(true);
    def.dispose(false);
    Blockly.Events.setGroup(false);
    await flushEvents();
    expect(ws.getBlocksByType('robProcedures_callnoreturn', false)).toHaveLength(0);

    ws.undo(false);
    await flushEvents();
    expect(ws.getBlocksByType('robProcedures_callnoreturn', false)).toHaveLength(1);
  });

  it('runs calls in the simulation', async () => {
    const { ws, start, def, addCall } = await createProgram('robProcedures_defreturn');
    addDeclaration(start);
    addDeclaration(def);
    const getX = Blockly.serialization.blocks.append(
      { type: 'variables_get', fields: { VAR: 'x' } },
      ws,
    );
    defined(def.getInput('RETURN')?.connection).connect(defined(getX.outputConnection));
    const setItem = Blockly.serialization.blocks.append(
      { type: 'variables_set', fields: { VAR: 'item' } },
      ws,
    );
    defined(start.nextConnection).connect(defined(setItem.previousConnection));
    const call = addCall();
    defined(setItem.getInput('VALUE')?.connection).connect(defined(call.outputConnection));
    const seven = Blockly.serialization.blocks.append(
      { type: 'math_number', fields: { NUM: 7 } },
      ws,
    );
    defined(call.getInput('ARG0')?.connection).connect(defined(seven.outputConnection));

    const interpreter = new StackMachineInterpreter(generateStackMachineBytecode(toAst(ws)));
    interpreter.stepFrame(0, 1000);
    expect(interpreter.getVariable('item')).toBe(7);
  });

  it('parses the return type of imported legacy calls', () => {
    const ws = new Blockly.Workspace();
    Blockly.serialization.blocks.append(
      {
        type: 'robControls_start',
        next: {
          block: {
            type: 'robActions_display_text',
            fields: { TYPE: 'TEXT' },
            inputs: {
              OUT: {
                block: {
                  type: 'robProcedures_callreturn',
                  extraState: { name: 'getString', output_type: 'String' },
                },
              },
            },
          },
        },
      },
      ws,
    );
    expect(toAst(ws).mainStatements[0]).toMatchObject({
      text: { kind: 'MethodCallExpr', name: 'getString', returnType: 'STRING' },
    });
  });
});

describe('conditional return', () => {
  beforeAll(() => registerNepoBlocks());

  /** Places a `robProcedures_ifreturn` with a returned value in a function definition. */
  async function returnIn(defType: string) {
    const ws = new Blockly.Workspace();
    const def = Blockly.serialization.blocks.append({ type: defType }, ws);
    const ifReturn = Blockly.serialization.blocks.append(
      {
        type: 'robProcedures_ifreturn',
        inputs: { VALUE: { block: { type: 'math_number', fields: { NUM: 1 } } } },
      },
      ws,
    );
    defined(def.getInput('STACK')?.connection).connect(defined(ifReturn.previousConnection));
    await flushEvents();
    return { ws, def, ifReturn };
  }

  it('has a value input only in functions with a return value', async () => {
    const { ws, ifReturn } = await returnIn('robProcedures_defnoreturn');
    expect(defined(ifReturn.getInput('VALUE')).connection).toBeNull();
    expect(ifReturn.saveExtraState?.()).toEqual({ value: 0 });
    // The value is kept next to the block.
    expect(ws.getBlocksByType('math_number', false)[0].getParent()).toBeNull();

    const { ifReturn: withValue } = await returnIn('robProcedures_defreturn');
    expect(withValue.getInputTargetBlock('VALUE')?.type).toBe('math_number');
    expect(withValue.saveExtraState?.()).toEqual({ value: 1 });
  });

  it('restores the shape of imported legacy blocks', () => {
    const ws = new Blockly.Workspace();
    const ifReturn = Blockly.serialization.blocks.append(
      { type: 'robProcedures_ifreturn', extraState: { value: 0 } },
      ws,
    );
    expect(defined(ifReturn.getInput('VALUE')).connection).toBeNull();
  });
});

describe('data types', () => {
  beforeAll(() => registerNepoBlocks());
  afterEach(() =>
    setBlocklyDataTypeSource(() => getRequiredPlatformManifest('ev3lejosv1').dataTypes),
  );

  const typeOptions = (block: Blockly.Block) =>
    (block.getField('TYPE') as Blockly.FieldDropdown).getOptions().map(([, value]) => value);

  it('offers the data types of the robot and keeps a type it does not offer', () => {
    setBlocklyDataTypeSource(() => getRequiredPlatformManifest('edisonv2').dataTypes);
    const ws = new Blockly.Workspace();
    const block = ws.newBlock('robLocalVariables_declare');
    expect(typeOptions(block)).toEqual(['Number', 'Boolean', 'Array_Number']);

    block.setFieldValue('Image', 'TYPE');
    expect(block.getFieldValue('TYPE')).toBe('Image');
    expect(typeOptions(block)).toEqual(['Number', 'Boolean', 'Array_Number', 'Image']);
  });

  it('defines per-robot type lists', () => {
    expect(getRequiredPlatformManifest('calliope2017NoBlue').dataTypes).toContain('Image');
    expect(getRequiredPlatformManifest('microbit').dataTypes).not.toContain('Colour');
    expect(getRequiredPlatformManifest('bob3').dataTypes).toEqual(['Number', 'Boolean', 'Colour']);
  });
});
