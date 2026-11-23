import { getRequiredPlatformManifest } from '@edulab/platforms';
import { C } from '@edulab/protocol';
import { describe, expect, it } from 'vitest';
import type { NepoExpr, NepoProgram, NepoStmt } from '../index.js';
import { generateStackMachineBytecode, stackMachineRobotOnly, supportsNode } from '../index.js';

const meta = (blockId: string) => ({ blockId, blockType: 'test' });

/** A statement that shows the value of `expr`. */
const show = (expr: NepoExpr): NepoStmt => ({
  kind: 'DisplayTextActionStmt',
  meta: meta(`show-${expr.meta.blockId}`),
  mode: 'TEXT',
  text: expr,
});

const connection: NepoExpr = { kind: 'NullConst', meta: meta('null') };

const STAND_INS: NepoStmt[] = [
  show({ kind: 'BluetoothConnectExpr', meta: meta('connect'), address: connection }),
  show({ kind: 'BluetoothWaitForConnectionExpr', meta: meta('wait') }),
  show({ kind: 'BluetoothReceiveExpr', meta: meta('receive'), connection }),
  show({ kind: 'BluetoothCheckConnectExpr', meta: meta('check'), connection }),
  {
    kind: 'BluetoothSendStmt',
    meta: meta('send'),
    connection,
    message: { kind: 'StringConst', meta: meta('text'), value: 'hi' },
  },
  show({
    kind: 'SensorExpr',
    meta: meta('seeker'),
    sensorType: 'IRSEEKER',
    mode: 'MODULATED',
    port: '2',
  }),
  show({ kind: 'PinReadExpr', meta: meta('pulse'), pin: 'S1', mode: 'PULSEHIGH' }),
  show({
    kind: 'CustomExtensionExpr',
    meta: meta('extValue'),
    extensionId: 'ext',
    symbol: 'value',
    args: {},
  }),
  {
    kind: 'CustomExtensionStmt',
    meta: meta('extAction'),
    extensionId: 'ext',
    symbol: 'act',
    args: {},
  },
];

describe('blocks the simulation only stands in for', () => {
  it('return what the robot returns when nothing arrives or is sensed', () => {
    const program: NepoProgram = {
      robot: 'ev3dev',
      startMeta: meta('start'),
      globalVariables: [],
      methods: [],
      mainStatements: STAND_INS,
    };
    const { ops } = generateStackMachineBytecode(program);
    const value = (blockId: string) =>
      ops.filter((op) => op[C.BLOCK_ID] === blockId).map((op) => [op[C.EXPR], op[C.VALUE]]);
    expect(value('connect')).toEqual([[C.NULL_CONST, undefined]]);
    expect(value('wait')).toEqual([[C.NULL_CONST, undefined]]);
    expect(value('receive')).toEqual([[C.STRING_CONST, '']]);
    expect(value('check')).toEqual([[C.BOOL_CONST, false]]);
    expect(value('seeker')).toEqual([[C.NUM_CONST, 0]]);
    expect(value('pulse')).toEqual([[C.NUM_CONST, 0]]);
    expect(value('extValue')).toEqual([[C.NUM_CONST, 0]]);
    // Sending and extension statements do nothing.
    expect(value('send')).toEqual([]);
    expect(value('extAction')).toEqual([]);
  });

  it('are not run on robots that run the simulation bytecode themselves', () => {
    const wedo = getRequiredPlatformManifest('wedo').codegen;
    for (const stmt of STAND_INS) {
      const node = stmt.kind === 'DisplayTextActionStmt' ? stmt.text : stmt;
      expect(stackMachineRobotOnly(node)).toBeDefined();
      expect(supportsNode('json', node, wedo)).toBe(false);
    }
  });
});
