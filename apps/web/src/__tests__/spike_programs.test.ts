import * as fs from 'node:fs';
import * as nodeModule from 'node:module';
import type { NepoExpr, NepoProgram, NepoStmt } from '@edulab/core-ast';
import { generatePythonSource } from '@edulab/core-ast';
import { getPresetConfiguration, getRequiredPlatformManifest } from '@edulab/platforms';
import type { RobotId } from '@edulab/protocol';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { compileMpy } from '../hardware/mpy_compiler.js';

const WASM_PATH = nodeModule
  .createRequire(import.meta.url)
  .resolve('@pybricks/mpy-cross-v6/build/mpy-cross-v6.wasm');

beforeAll(() => {
  // The compiler fetches its WebAssembly file, as in the browser; here it comes from disk.
  vi.stubGlobal('fetch', () =>
    Promise.resolve(
      new Response(fs.readFileSync(WASM_PATH), { headers: { 'Content-Type': 'application/wasm' } }),
    ),
  );
});

const meta = (blockId: string) => ({ blockId, blockType: 'test' });
const num = (value: number): NepoExpr => ({ kind: 'NumConst', meta: meta('n'), value });
const sensor = (sensorType: string, mode: string, port: string, slot?: string): NepoExpr => ({
  kind: 'SensorExpr',
  meta: meta('s'),
  sensorType,
  mode,
  port,
  slot,
});
const show = (text: NepoExpr): NepoStmt => ({
  kind: 'DisplayTextActionStmt',
  meta: meta('t'),
  mode: 'TEXT',
  text,
});
const image: NepoExpr = {
  kind: 'ImageConst',
  meta: meta('i'),
  grid: [
    [0, 9, 0, 9, 0],
    [9, 9, 9, 9, 9],
    [9, 9, 9, 9, 9],
    [0, 9, 9, 9, 0],
    [0, 0, 9, 0, 0],
  ],
};

/** A program with every block the Pybricks generator translates, so that it calls every helper. */
const EVERYTHING: NepoStmt[] = [
  { kind: 'DriveActionStmt', meta: meta('a'), direction: 'FOREWARD', speed: num(30) },
  {
    kind: 'DriveActionStmt',
    meta: meta('b'),
    direction: 'BACKWARD',
    speed: num(30),
    distance: num(10),
    regulated: false,
  },
  { kind: 'TurnActionStmt', meta: meta('c'), direction: 'RIGHT', speed: num(30), angle: num(90) },
  { kind: 'TurnActionStmt', meta: meta('d'), direction: 'LEFT', speed: num(30) },
  {
    kind: 'CurveActionStmt',
    meta: meta('e'),
    direction: 'FOREWARD',
    speedLeft: num(10),
    speedRight: num(30),
    distance: num(20),
  },
  {
    kind: 'CurveActionStmt',
    meta: meta('f'),
    direction: 'BACKWARD',
    speedLeft: num(10),
    speedRight: num(30),
  },
  { kind: 'StopDriveStmt', meta: meta('g') },
  { kind: 'MotorOnActionStmt', meta: meta('h'), port: 'A', speed: num(50) },
  {
    kind: 'MotorOnActionStmt',
    meta: meta('i'),
    port: 'A',
    speed: num(50),
    durationMode: 'MILLISECONDS',
    durationValue: num(500),
  },
  { kind: 'MotorStopActionStmt', meta: meta('j'), port: 'A' },
  show(sensor('COLOR', 'COLOUR', 'C')),
  show(sensor('COLOR', 'LIGHT', 'C')),
  show(sensor('COLOR', 'AMBIENTLIGHT', 'C')),
  show(sensor('COLOR', 'RGB', 'C')),
  show(sensor('ULTRASONIC', 'DISTANCE', 'D')),
  show(sensor('TOUCH', 'PRESSED', 'F')),
  show(sensor('ENCODER', 'DISTANCE', 'A')),
  show(sensor('GYRO', 'RATE', '_G')),
  show(sensor('GYRO', 'ANGLE', '_G', 'Y')),
  show(sensor('GESTURE', 'UP', '_G')),
  show(sensor('GESTURE', 'TAPPED', '_G')),
  show(sensor('GESTURE', 'SHAKE', '_G')),
  show(sensor('GESTURE', 'FREEFALL', '_G')),
  show(sensor('KEYS', 'PRESSED', 'R')),
  show(sensor('TIMER', 'VALUE', '1')),
  { kind: 'SensorResetStmt', meta: meta('k'), sensorType: 'GYRO', port: '_G' },
  { kind: 'DisplayImageActionStmt', meta: meta('l'), mode: 'IMAGE', image },
  {
    kind: 'DisplayImageActionStmt',
    meta: meta('m'),
    mode: 'ANIMATION',
    image: { kind: 'ListCreateExpr', meta: meta('n'), itemType: 'IMAGE', items: [image, image] },
  },
  { kind: 'ClearDisplayActionStmt', meta: meta('o') },
  {
    kind: 'LedOnActionStmt',
    meta: meta('p'),
    port: '_R',
    color: { kind: 'ColorConst', meta: meta('q'), hexValue: '#3590f5' },
  },
  { kind: 'LedOffActionStmt', meta: meta('r'), port: '_R' },
  { kind: 'PlayNoteActionStmt', meta: meta('s'), frequency: 261.626, duration: 500 },
  {
    kind: 'WaitStmt',
    meta: meta('t'),
    branches: [{ condition: sensor('TOUCH', 'PRESSED', 'F'), statements: [] }],
  },
  { kind: 'WaitTimeStmt', meta: meta('u'), durationMs: num(100) },
];

/** Both SPIKE firmwares. */
const SPIKE_ROBOTS: RobotId[] = ['spikePybricks', 'spike'];

describe('SPIKE programs', () => {
  it.each(SPIKE_ROBOTS)('compile to bytecode, helpers included, on %s', async (robot) => {
    const program: NepoProgram = {
      robot,
      startMeta: meta('start'),
      globalVariables: [],
      methods: [],
      mainStatements: EVERYTHING,
    };
    const source = generatePythonSource(
      program,
      getPresetConfiguration(robot).configuration,
      getRequiredPlatformManifest(robot).codegen,
    );
    // Compiling checks the MicroPython syntax, also of the LEGO firmware's programs.
    const { mpy, errors } = await compileMpy(source, WASM_PATH);
    expect(errors).toEqual([]);
    expect(mpy?.[0]).toBe(0x4d);
  });
});
