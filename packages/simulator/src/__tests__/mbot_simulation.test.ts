import { getRequiredPlatformManifest } from '@edulab/platforms';
import { C } from '@edulab/protocol';
import type { ConfigurationModel, StackMachineInstruction } from '@edulab/protocol';
import { describe, expect, it } from 'vitest';
import { chassisFills, collectSimValues, SimulationScene } from '../index.js';

const manifest = getRequiredPlatformManifest('mbot');
const standard = manifest.presetConfigurations[0].configuration;

/** Reads a sensor into the variable `name`. */
const read = (
  name: string,
  sensorType: string,
  mode: string,
  port: string,
  slot?: string,
): StackMachineInstruction[] => [
  {
    opc: C.GET_SAMPLE,
    [C.SENSOR_TYPE]: sensorType,
    [C.SENSOR_MODE]: mode,
    [C.PORT]: port,
    ...(slot ? { [C.SLOT]: slot } : {}),
  },
  { opc: C.ASSIGN_STMT, [C.NAME]: name },
];

function mbot(ops: StackMachineInstruction[], configuration: ConfigurationModel = standard) {
  const scene = new SimulationScene();
  const robot = scene.addRobot({ manifest, configuration, bytecode: { ops } });
  return { scene, robot };
}

describe('the mBot in the simulation', () => {
  it('sees a line with the left or the right sensor of its line follower', () => {
    const { scene, robot } = mbot([
      ...read('left', 'infrared', 'line', '2', '1'),
      ...read('right', 'infrared', 'line', '2', '2'),
    ]);
    // The floor is black left of the robot's middle, as seen in its heading.
    const { x, y, thetaRad } = robot.pose;
    scene.groundSampler = (px, py) =>
      -(px - x) * Math.sin(thetaRad) + (py - y) * Math.cos(thetaRad) < 0
        ? [0, 0, 0]
        : [255, 255, 255];
    scene.step(1 / 60, 0);
    expect([robot.interpreter.getVariable('left'), robot.interpreter.getVariable('right')]).toEqual(
      [true, false],
    );
    // The chassis shows which side sees the line.
    expect(chassisFills(robot)).toMatchObject({
      'sensor-infrared-center-left': '#000000',
      'sensor-infrared-center-right': '#ffffff',
    });
    // The sensor values show both sides as true or false.
    const infrared = collectSimValues(scene, robot).sensors.find(
      (s) => s.sensorType === 'infrared',
    );
    expect(infrared?.modes).toEqual([
      { mode: 'line_1', value: true, unit: undefined },
      { mode: 'line_2', value: false, unit: undefined },
    ]);
  });

  it('measures the ambient light set in the robot view with its light sensors', () => {
    const { scene, robot } = mbot(read('light', 'light', 'light', '6'));
    scene.setBoardInputs(robot, { lightPercent: 42 });
    scene.step(1 / 60, 0);
    expect(robot.interpreter.getVariable('light')).toBe(42);
  });

  it('lights its left and right RGB LED on the chassis', () => {
    const { scene, robot } = mbot([
      { opc: C.EXPR, [C.EXPR]: C.COLOR_CONST, [C.VALUE]: '#cc0000' },
      { opc: C.RGBLED_ON_ACTION, [C.PORT]: 'RGB_L' },
      // The LEDs show while the program runs.
      { opc: C.EXPR, [C.EXPR]: C.NUM_CONST, [C.VALUE]: 1000 },
      { opc: C.WAIT_TIME_STMT },
    ]);
    scene.step(1 / 60, 0);
    const fills = chassisFills(robot);
    expect(fills['led-rgb-left']).toBe('#cc0000');
    expect(fills['led-rgb-right']).toBeUndefined();
  });

  it('shows the LED matrix on the chassis only if it is configured', () => {
    const withoutMatrix: ConfigurationModel = {
      ...standard,
      components: Object.fromEntries(
        Object.entries(standard.components).filter(([, c]) => c.componentType !== 'LEDMATRIX'),
      ),
    };
    expect(mbot([], standard).robot.hiddenSensorElementIds).not.toContain('display-matrix-16x8');
    expect(mbot([], withoutMatrix).robot.hiddenSensorElementIds).toContain('display-matrix-16x8');
  });
});
