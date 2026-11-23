// @vitest-environment jsdom
import * as Blockly from 'blockly';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { BlocklyWorkspaceState } from '@edulab/core-ast';
import { getRequiredPlatformManifest } from '@edulab/platforms';
import { setBlocklyLocale } from '../blockly/blockly_locale.js';
import { saveWorkspaceState } from '../blockly/blockly_typing.js';
import { registerNepoBlocks } from '../blockly/nepo_blocks.js';
import { setBlocklyRobotSource } from '../blockly/robot_features.js';
import { useLabStore } from '../store/use_lab_store.js';

/** The workspace state of the start block followed by `block`, disabled by the user if asked. */
function programWith(block: Blockly.serialization.blocks.State, disabled: boolean) {
  const ws = new Blockly.Workspace();
  const start = Blockly.serialization.blocks.append({ type: 'robControls_start', id: 'start' }, ws);
  const appended = Blockly.serialization.blocks.append(block, ws);
  const next = appended.previousConnection;
  if (next) start.nextConnection?.connect(next);
  appended.setDisabledReason(disabled, Blockly.constants.MANUALLY_DISABLED);
  const state: BlocklyWorkspaceState = saveWorkspaceState(ws);
  ws.dispose();
  return state;
}

/** The codes of the diagnostics of the program in the store. */
const codes = () => useLabStore.getState().diagnostics.map((d) => d.code);

describe('blocks disabled by the user', () => {
  beforeAll(() => {
    registerNepoBlocks();
    setBlocklyLocale('en');
    useLabStore.getState().setRobotPlatform('calliopev3');
    setBlocklyRobotSource(() => getRequiredPlatformManifest('calliopev3'));
  });
  afterAll(() => setBlocklyRobotSource(() => undefined));

  it('are not validated and do not prevent running', () => {
    const wait: Blockly.serialization.blocks.State = { type: 'robControls_wait_time', id: 'wait' };
    useLabStore.getState().updateWorkspaceState(programWith(wait, false));
    expect(codes()).toEqual(['MISSING_INPUT']);
    useLabStore.getState().updateWorkspaceState(programWith(wait, true));
    expect(codes()).toEqual([]);
  });

  it('are not reported as working on the robot only', () => {
    const send: Blockly.serialization.blocks.State = {
      type: 'mbedCommunication_sendBlock',
      id: 'send',
      inputs: { sendData: { block: { type: 'math_number', id: 'n', fields: { NUM: 1 } } } },
    };
    useLabStore.getState().updateWorkspaceState(programWith(send, false));
    expect(codes()).toEqual(['ROBOT_ONLY']);
    useLabStore.getState().updateWorkspaceState(programWith(send, true));
    expect(codes()).toEqual([]);
  });

  it('make the calls of a disabled function an error', () => {
    const ws = new Blockly.Workspace();
    const start = Blockly.serialization.blocks.append({ type: 'robControls_start' }, ws);
    const def = Blockly.serialization.blocks.append({ type: 'robProcedures_defnoreturn' }, ws);
    const callState: Blockly.serialization.blocks.State = {
      type: 'robProcedures_callnoreturn',
      extraState: { name: def.getField('NAME')?.getText(), args: [] },
    };
    const call = Blockly.serialization.blocks.append(callState, ws);
    if (call.previousConnection) start.nextConnection?.connect(call.previousConnection);
    useLabStore.getState().updateWorkspaceState(saveWorkspaceState(ws));
    expect(codes()).toEqual([]);

    def.setDisabledReason(true, Blockly.constants.MANUALLY_DISABLED);
    useLabStore.getState().updateWorkspaceState(saveWorkspaceState(ws));
    const diagnostics = useLabStore.getState().diagnostics;
    expect(diagnostics.map((d) => [d.code, d.messageI18nKey, d.blockId])).toEqual([
      ['FUNCTION_UNDEFINED', 'VALIDATION_FUNCTION_DISABLED', call.id],
    ]);
    ws.dispose();
  });
});
