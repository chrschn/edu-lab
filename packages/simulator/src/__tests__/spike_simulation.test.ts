import { getRequiredPlatformManifest } from '@edulab/platforms';
import type { ConfigurationModel, StackMachineInstruction } from '@edulab/protocol';
import { C } from '@edulab/protocol';
import { describe, expect, it } from 'vitest';
import { resolveDriveTrain } from '../engine/drive_train.js';
import type { SimRobotInstance, SimRobotPose } from '../index.js';
import { SimulationScene } from '../index.js';

const num = (value: number): StackMachineInstruction => ({
  opc: C.EXPR,
  [C.EXPR]: C.NUM_CONST,
  [C.VALUE]: value,
});
const store = (name: string): StackMachineInstruction => ({
  opc: C.VAR_DECLARATION,
  [C.NAME]: name,
});
const sample = (type: string, mode: string, slot?: string): StackMachineInstruction => ({
  opc: C.GET_SAMPLE,
  [C.SENSOR_TYPE]: type,
  [C.SENSOR_MODE]: mode,
  [C.PORT]: 'NO_PORT',
  ...(slot ? { [C.SLOT]: slot } : {}),
});

/** A SPIKE robot (or another robot) running the bytecode in a scene without obstacles. */
function spike(
  ops: StackMachineInstruction[],
  pose?: SimRobotPose,
  robotId = 'spikePybricks',
): { scene: SimulationScene; robot: SimRobotInstance } {
  const manifest = getRequiredPlatformManifest(robotId);
  const scene = new SimulationScene();
  scene.obstacles = [];
  const robot = scene.addRobot({
    manifest,
    configuration: manifest.presetConfigurations[0].configuration,
    bytecode: { ops: [...ops, { opc: C.STOP }] },
    initialPose: pose,
  });
  return { scene, robot };
}

/** Steps the scene for `seconds` from `startMs`; returns the time at the end. */
function run(scene: SimulationScene, seconds: number, startMs = 0): number {
  let now = startMs;
  for (let i = 0; i < seconds * 60; i++) {
    now += 1000 / 60;
    scene.step(1 / 60, now);
  }
  return now;
}

describe('SPIKE simulation', () => {
  it('stalls unregulated drive motors at a wall, while regulated ones keep turning', () => {
    const drive = (regulated: boolean) => {
      // Facing the right wall, a few cm away.
      const { scene, robot } = spike(
        [
          num(50),
          {
            opc: C.DRIVE_ACTION,
            [C.DRIVE_DIRECTION]: C.FOREWARD,
            [C.SPEED_ONLY]: true,
            ...(regulated ? {} : { [C.REGULATED]: false }),
          },
          num(3000),
          { opc: C.WAIT_TIME_STMT },
        ],
        { x: 300, y: 100, thetaRad: 0 },
      );
      run(scene, 2);
      return robot.interpreter.hardwareState.motors[robot.driveTrain.leftPort].angle;
    };
    expect(drive(false)).toBeLessThan(drive(true) / 2);
  });

  it('lets a floating motor run out, and stops a braking one at once', () => {
    const turned = (mode: string) => {
      const { scene, robot } = spike([
        num(50),
        { opc: C.MOTOR_ON_ACTION, [C.PORT]: 'c', [C.SPEED_ONLY]: true },
        num(500),
        { opc: C.WAIT_TIME_STMT },
        { opc: C.MOTOR_STOP, [C.PORT]: 'c', [C.MODE]: mode },
        num(2000),
        { opc: C.WAIT_TIME_STMT },
      ]);
      const motor = () => robot.interpreter.hardwareState.motors.c;
      const at = run(scene, 0.55);
      const atStop = motor().angle;
      run(scene, 1, at);
      return motor().angle - atStop;
    };
    expect(turned(C.FLOAT)).toBeGreaterThan(20);
    expect(turned(C.NONFLOAT)).toBe(0);
  });

  it('senses how the hub lies, its tilt and gestures for a moment', () => {
    const { scene, robot } = spike([
      sample('gesture', 'up'),
      store('up'),
      sample('gyro', 'angle', 'X'),
      store('pitch'),
      sample('gesture', 'shake'),
      store('shaken'),
      num(2000),
      { opc: C.WAIT_TIME_STMT },
      sample('gesture', 'shake'),
      store('stillShaken'),
    ]);
    scene.setHubOrientation(robot, 'up');
    scene.triggerGesture(robot, 'shake', 0);
    run(scene, 3);
    expect(robot.interpreter.getVariable('up')).toBe(true);
    expect(robot.interpreter.getVariable('pitch')).toBe(90);
    expect(robot.interpreter.getVariable('shaken')).toBe(true);
    expect(robot.interpreter.getVariable('stillShaken')).toBe(false);
  });

  it('reports the heading from -180 to 180 degrees on SPIKE, from 0 to 360 elsewhere', () => {
    const heading = (robotId: string) => {
      const { scene, robot } = spike(
        [sample('gyro', 'angle'), store('heading')],
        { x: 100, y: 100, thetaRad: (3 * Math.PI) / 2 },
        robotId,
      );
      run(scene, 0.1);
      return robot.interpreter.getVariable('heading');
    };
    expect(heading('spikePybricks')).toBe(-90);
    expect(heading('ev3dev')).toBe(270);
  });

  it('measures how fast the robot turns', () => {
    const { scene, robot } = spike([
      num(50),
      { opc: C.TURN_ACTION, [C.TURN_DIRECTION]: C.LEFT, [C.SPEED_ONLY]: true },
      num(500),
      { opc: C.WAIT_TIME_STMT },
      sample('gyro', 'rate'),
      store('rate'),
    ]);
    run(scene, 1);
    expect(Math.abs(Number(robot.interpreter.getVariable('rate')))).toBeGreaterThan(10);
  });

  it('drives with the motors that the drive component names', () => {
    const config: ConfigurationModel = {
      robot: 'spikePybricks',
      components: {
        _D: {
          id: 'd',
          name: '_D',
          componentType: 'DIFFERENTIALDRIVE',
          isBuiltin: false,
          connections: { MOTOR_L: 'C', MOTOR_R: 'D' },
          properties: {},
        },
      },
    };
    expect(resolveDriveTrain(config)).toMatchObject({ leftPort: 'c', rightPort: 'd' });
  });
});
