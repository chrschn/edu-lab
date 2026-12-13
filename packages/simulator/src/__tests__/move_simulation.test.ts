import { generateStackMachineBytecode } from '@edulab/core-ast';
import type { NepoExpr, NepoProgram, NepoStmt } from '@edulab/core-ast';
import { getPresetConfiguration, getRequiredPlatformManifest } from '@edulab/platforms';
import { describe, expect, it } from 'vitest';
import type { SimHubOrientation, SimRobotInstance, SimRobotPose } from '../index.js';
import { SimulationScene } from '../index.js';

const meta = (blockId: string) => ({ blockId, blockType: 'test' });
const num = (value: number): NepoExpr => ({ kind: 'NumConst', meta: meta('n'), value });
const sensor = (sensorType: string, mode: string, port: string, slot?: string): NepoExpr => ({
  kind: 'SensorExpr',
  meta: meta(`${sensorType}-${mode}`),
  sensorType,
  mode,
  port,
  slot,
});

/** Runs a program that sets the variable `v` to `value` on the Boost starter bot. */
function run(
  value: NepoExpr,
  { pose, orientation }: { pose?: SimRobotPose; orientation?: SimHubOrientation } = {},
): SimRobotInstance {
  const manifest = getRequiredPlatformManifest('movePybricks');
  const configuration = getPresetConfiguration('movePybricks').configuration;
  const statements: NepoStmt[] = [
    { kind: 'AssignStmt', meta: meta('a'), varName: 'v', expr: value },
  ];
  const program: NepoProgram = {
    robot: 'movePybricks',
    startMeta: meta('start'),
    globalVariables: [{ name: 'v', varType: 'NUMBER', meta: meta('g'), value: num(-1) }],
    methods: [],
    mainStatements: statements,
  };
  const scene = new SimulationScene();
  scene.obstacles = [];
  const robot: SimRobotInstance = scene.addRobot({
    manifest,
    configuration,
    bytecode: generateStackMachineBytecode(program, configuration),
    initialPose: pose,
  });
  if (orientation) scene.setHubOrientation(robot, orientation);
  for (let frame = 0; frame < 30 && !scene.isProgramFinished(); frame++) {
    scene.step(1 / 60, frame * 17);
  }
  return robot;
}

/** The value `run` sets the variable `v` to. */
function read(
  value: NepoExpr,
  options: { pose?: SimRobotPose; orientation?: SimHubOrientation } = {},
): unknown {
  return run(value, options).interpreter.getVariable('v');
}

describe('Move hub simulation', () => {
  it('divides whole numbers, rounding down as the hub does', () => {
    const divide = (left: number, right: number): NepoExpr => ({
      kind: 'BinaryExpr',
      meta: meta('d'),
      op: 'DIVIDE',
      left: num(left),
      right: num(right),
    });
    expect(read(divide(7, 2))).toBe(3);
    expect(read(divide(-7, 2))).toBe(-4);
  });

  it("reads the colour sensor's relative distance, 100 % beyond its range", () => {
    // Facing the right wall a few cm away, and the open scene.
    const near = read(sensor('COLOR', 'DISTANCE', 'C'), { pose: { x: 308, y: 100, thetaRad: 0 } });
    const far = read(sensor('COLOR', 'DISTANCE', 'C'), { pose: { x: 100, y: 100, thetaRad: 0 } });
    expect(near).toBeGreaterThanOrEqual(0);
    expect(near).toBeLessThan(100);
    expect(far).toBe(100);
  });

  it("shows the sensor's colour on its indicator and hides the unused left sensor", () => {
    const robot = run(sensor('COLOR', 'COLOUR', 'C'));
    expect(robot.hiddenSensorElementIds).toEqual(['sensor-color-left']);
    expect(Object.keys(robot.sensorFills)).toEqual(['sensor-color-right-indicator']);
  });

  it('reads the tilt of the hub as it lies', () => {
    expect(read(sensor('GYRO', 'ANGLE', 'NO_PORT', 'X'), { orientation: 'up' })).toBe(90);
    expect(read(sensor('GYRO', 'ANGLE', 'NO_PORT', 'Y'), { orientation: 'left' })).toBe(90);
  });
});
