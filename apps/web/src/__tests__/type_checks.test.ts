import { parseBlocklyWorkspaceToAst, validateProgramAgainstConfiguration } from '@edulab/core-ast';
import * as Blockly from 'blockly';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadWorkspaceState, saveWorkspaceState } from '../blockly/blockly_typing.js';
import { registerNepoBlocks } from '../blockly/nepo_blocks.js';
import { fitsInput } from '../blockly/type_checks.js';
import { addDeclaration } from '../blockly/variable_blocks.js';

/** Fires queued Blockly events, including those queued by `onchange` handlers. */
const flushEvents = async () => {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setTimeout(resolve, 0));
};

const getter = (name: string) => ({
  type: 'variables_get',
  id: `get_${name}`,
  fields: { VAR: name },
});

/** A program with a Number variable `n`, a String variable `s`, and a drive block. */
function createProgram() {
  const ws = new Blockly.Workspace();
  const start = Blockly.serialization.blocks.append({ type: 'robControls_start' }, ws);
  const n = addDeclaration(start);
  n.setFieldValue('n', 'VAR');
  const s = addDeclaration(start);
  s.setFieldValue('s', 'VAR');
  s.setFieldValue('String', 'TYPE');
  const drive = Blockly.serialization.blocks.append({ type: 'robActions_motorDiff_on' }, ws);
  const previous = drive.previousConnection;
  if (previous) start.nextConnection?.connect(previous);
  return { ws, n, drive };
}

/** Plugs a getter of `name` into the drive block's power input. */
function plugGetter(drive: Blockly.Block, name: string): Blockly.Block {
  const block = Blockly.serialization.blocks.append(getter(name), drive.workspace);
  const output = block.outputConnection;
  if (output) drive.getInput('POWER')?.connection?.connect(output);
  return block;
}

const typeErrors = (ws: Blockly.Workspace) =>
  validateProgramAgainstConfiguration(parseBlocklyWorkspaceToAst(saveWorkspaceState(ws)), {
    robot: 'ev3lejosv1',
    components: {},
  })
    .diagnostics.filter((d) => d.code === 'TYPE_MISMATCH')
    .map((d) => d.blockId);

describe('type checks', () => {
  beforeAll(() => registerNepoBlocks());

  it('lets only blocks of the expected type into an input', () => {
    const { drive } = createProgram();
    expect(fitsInput(drive, 'POWER', getter('n'))).toBe(true);
    expect(fitsInput(drive, 'POWER', getter('s'))).toBe(false);
    expect(fitsInput(drive, 'POWER', { type: 'text', id: 't', fields: { TEXT: 'x' } })).toBe(false);
  });

  it('lets only blocks of the outer input type into the branches of a ternary', () => {
    const { ws, drive } = createProgram();
    const ternary = Blockly.serialization.blocks.append({ type: 'logic_ternary' }, ws);
    const output = ternary.outputConnection;
    if (output) drive.getInput('POWER')?.connection?.connect(output);
    for (const branch of ['THEN', 'ELSE']) {
      expect(fitsInput(ternary, branch, getter('n'))).toBe(true);
      expect(fitsInput(ternary, branch, getter('s'))).toBe(false);
    }
  });

  it('keeps a connection whose type no longer fits, and reports it', async () => {
    const { ws, n, drive } = createProgram();
    const get = plugGetter(drive, 'n');
    await flushEvents();
    expect(typeErrors(ws)).toEqual([]);

    n.setFieldValue('String', 'TYPE');
    await flushEvents();
    expect(get.getParent()).toBe(drive);
    expect(typeErrors(ws)).toEqual(['get_n']);

    // A saved program with the mismatch loads with all its connections.
    const reloaded = new Blockly.Workspace();
    loadWorkspaceState(saveWorkspaceState(ws), reloaded);
    expect(reloaded.getBlockById('get_n')?.getParent()?.type).toBe('robActions_motorDiff_on');
  });

  it('offers a getter only the variables that fit its input, keeping its own', () => {
    const { drive } = createProgram();
    const field = plugGetter(drive, 's').getField('VAR');
    if (!(field instanceof Blockly.FieldDropdown)) throw new Error('VAR is not a dropdown');
    expect(field.getOptions().map((option) => option[1])).toEqual(['n', 's']);
    field.setValue('n');
    expect(field.getOptions().map((option) => option[1])).toEqual(['n']);
  });
});
