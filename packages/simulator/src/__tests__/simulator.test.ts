import {
  ALL_ROBOT_PLATFORMS,
  getRequiredPlatformManifest,
  SIM_BACKGROUNDS,
  simBackgroundsFor,
} from '@edulab/platforms';
import { C } from '@edulab/protocol';
import type { RobotId } from '@edulab/protocol';
import { describe, expect, it } from 'vitest';
import {
  chassisFills,
  chassisMatrixFills,
  MIN_OBSTACLE_SIZE_CM,
  SimulationScene,
} from '../index.js';
import { robotDrives } from '../engine/drive_train.js';
import type { SimObstacle } from '../index.js';

describe('@edulab/simulator', () => {
  it('drives a stationary board only on a part with a drive, like the Calli:bot', () => {
    const calliope = getRequiredPlatformManifest('calliope2017NoBlue');
    const preset = (id: string) => {
      const found = calliope.presetConfigurations.find((p) => p.id === id);
      if (!found) throw new Error(`No preset ${id}`);
      return found.configuration;
    };
    const scene = new SimulationScene();
    const add = (presetId: string) =>
      scene.addRobot({
        manifest: calliope,
        configuration: preset(presetId),
        bytecode: { ops: [] },
      });
    expect(robotDrives(add('standard'))).toBe(false);
    expect(robotDrives(add('callibot2'))).toBe(true);
  });

  it('activates SVG sensor mounts by cardinality (1 vs 2 ultrasonic sensors) and executes stack-machine bytecode', () => {
    const ev3Manifest = getRequiredPlatformManifest('ev3dev');
    const scene = new SimulationScene();

    // 1 ultrasonic sensor -> activates 'sensor-ultrasonic-center' and hides left/right/rear
    const singleUltraConfig = ev3Manifest.presetConfigurations[0].configuration;
    const robot1 = scene.addRobot({
      manifest: ev3Manifest,
      configuration: singleUltraConfig,
      bytecode: {
        ops: [
          { opc: C.EXPR, [C.EXPR]: C.NUM_CONST, [C.VALUE]: 50 },
          { opc: C.DRIVE_ACTION, [C.DRIVE_DIRECTION]: C.FOREWARD, [C.SPEED_ONLY]: true },
          { opc: C.STOP },
        ],
      },
    });

    const ultraMounts1 = robot1.activeSensorMounts.filter((m) => m.componentType === 'ULTRASONIC');
    expect(ultraMounts1).toHaveLength(1);
    expect(ultraMounts1[0].svgElementId).toBe('sensor-ultrasonic-center');
    expect(robot1.hiddenSensorElementIds).toContain('sensor-ultrasonic-left');
    expect(robot1.hiddenSensorElementIds).toContain('sensor-ultrasonic-right');

    // Step simulation and verify differential drive kinematics moves robot forward
    const initialX = robot1.pose.x;
    scene.step(0.1);
    expect(robot1.pose.x).toBeGreaterThan(initialX);

    // 2 ultrasonic sensors show the left and right elements and hide the center one
    const dualUltraConfig = {
      ...singleUltraConfig,
      components: {
        ...singleUltraConfig.components,
        '1': {
          id: 'u1',
          name: '1',
          componentType: 'ULTRASONIC',
          isBuiltin: false,
          connections: { PORT: '1' },
          properties: {},
        },
      },
    };
    const robot2 = scene.addRobot({
      manifest: ev3Manifest,
      configuration: dualUltraConfig,
      bytecode: { ops: [{ opc: C.STOP }] },
    });
    const ultraMounts2 = robot2.activeSensorMounts.filter((m) => m.componentType === 'ULTRASONIC');
    expect(ultraMounts2.map((m) => m.svgElementId)).toEqual([
      'sensor-ultrasonic-left',
      'sensor-ultrasonic-right',
    ]);
    expect(robot2.hiddenSensorElementIds).toContain('sensor-ultrasonic-center');
  });

  it('shows the EV3 brick light on its status LED, flashing in its mode', () => {
    const ev3Manifest = getRequiredPlatformManifest('ev3dev');
    const scene = new SimulationScene();
    const robot = scene.addRobot({
      manifest: ev3Manifest,
      configuration: ev3Manifest.presetConfigurations[0].configuration,
      bytecode: {
        ops: [
          { opc: C.LIGHT_ACTION, [C.PORT]: '_L', [C.MODE]: 'on', [C.COLOR]: 'orange' },
          { opc: C.STOP },
        ],
      },
    });
    const leds = robot.interpreter.hardwareState.actions.leds;
    const ledFill = (nowMs = 0) => chassisFills(robot, nowMs)['led-status'];

    // Never switched on: drawn as in the SVG
    expect(ledFill()).toBeUndefined();
    robot.interpreter.executeSingleOp();
    expect(ledFill()).toBe('orange');

    // Flashing: lit in the second half of each second; double flashing: twice in it
    leds['_L'] = { mode: 'flash', color: 'red' };
    expect([ledFill(1200), ledFill(1700)]).toEqual([undefined, 'red']);
    leds['_L'] = { mode: 'double_flash', color: 'red' };
    expect([ledFill(1200), ledFill(1600), ledFill(1750), ledFill(1900)]).toEqual([
      undefined,
      'red',
      undefined,
      'red',
    ]);
    // Reset: flashing green
    leds['_L'] = { mode: 'reset', color: 'green' };
    expect([ledFill(1200), ledFill(1700)]).toEqual([undefined, 'green']);

    leds['_L'] = { mode: 'off', color: '#000000' };
    expect(ledFill(1700)).toBeUndefined();

    // Once the program has ended, the LED is drawn as in the SVG again
    leds['_L'] = { mode: 'on', color: 'orange' };
    for (let i = 0; i < 5 && !scene.isProgramFinished(); i++) scene.step(1 / 60, i * 16);
    expect(scene.isProgramFinished()).toBe(true);
    expect(ledFill()).toBeUndefined();
  });

  it('ends the programs when stopped, which turns the LEDs back to the SVG color', () => {
    const ev3Manifest = getRequiredPlatformManifest('ev3dev');
    const scene = new SimulationScene();
    const robot = scene.addRobot({
      manifest: ev3Manifest,
      configuration: ev3Manifest.presetConfigurations[0].configuration,
      bytecode: {
        ops: [
          { opc: C.LIGHT_ACTION, [C.PORT]: '_L', [C.MODE]: 'on', [C.COLOR]: 'red' },
          { opc: C.STOP },
        ],
      },
    });
    robot.interpreter.executeSingleOp();
    expect(chassisFills(robot)['led-status']).toBe('red');

    scene.stopProgram();
    expect(scene.isProgramFinished()).toBe(true);
    expect(chassisFills(robot)['led-status']).toBeUndefined();
  });

  it("shows the image of the matrix on a chassis that draws its LEDs, in the robot's colors", () => {
    const spike = getRequiredPlatformManifest('spike');
    const colors = spike.robotView?.matrix?.colors ?? [];
    const scene = new SimulationScene();
    const robot = scene.addRobot({
      manifest: spike,
      configuration: spike.presetConfigurations[0].configuration,
      bytecode: { ops: [{ opc: C.STOP }] },
    });
    const order = robot.chassisGeometry.matrixCells ?? [];
    expect(order.flat().sort((a, b) => a - b)).toEqual(Array.from({ length: 25 }, (_, i) => i));

    // Nothing shown yet: all LEDs drawn as in the SVG
    expect(chassisMatrixFills(robot).filter(Boolean)).toEqual([]);
    const image = Array.from({ length: 5 }, (_, r) =>
      Array.from({ length: 5 }, (_, c) => (r === c ? 9 : r === 0 && c === 4 ? 1 : 0)),
    );
    robot.interpreter.hardwareState.actions.display = {
      kind: 'image',
      images: [image],
      sinceMs: 0,
    };
    const fills = chassisMatrixFills(robot);
    order.forEach((row, r) =>
      row.forEach((child, c) => {
        const level = image[r][c];
        expect(fills[child]).toBe(level > 0 ? colors[level - 1] : undefined);
      }),
    );

    // Once the program has stopped, all LEDs are off again
    scene.stopProgram();
    expect(chassisMatrixFills(robot)).toEqual([]);

    // A board drawing its display as one shape shows no LEDs
    const microbit = getRequiredPlatformManifest('microbit');
    const board = new SimulationScene().addRobot({
      manifest: microbit,
      configuration: microbit.presetConfigurations[0].configuration,
      bytecode: { ops: [] },
    });
    board.interpreter.hardwareState.actions.display = {
      kind: 'image',
      images: [image],
      sinceMs: 0,
    };
    expect(chassisMatrixFills(board)).toEqual([]);
  });

  it('presses a touch sensor only when its bumper touches an obstacle', () => {
    const ev3Manifest = getRequiredPlatformManifest('ev3dev');
    const scene = new SimulationScene();
    const robot = scene.addRobot({
      manifest: ev3Manifest,
      configuration: ev3Manifest.presetConfigurations[0].configuration,
      bytecode: { ops: [{ opc: C.STOP }] },
      initialPose: { x: 56, y: 100, thetaRad: 0 },
    });
    const mount = robot.activeSensorMounts.find((m) => m.componentType === 'TOUCH');
    if (!mount?.outline) throw new Error('no touch sensor');
    const pressed = () => robot.interpreter.hardwareState.sensors[mount.port]?.touch?.values;
    const bumperFront = Math.max(...mount.outline.map((p) => p.x));
    expect(robot.sensorFills['sensor-touch-front']).toBeUndefined();

    // The obstacle starts at x = 192; 5 mm in front of it, the bumper is not pressed yet
    robot.pose.x = 192 - 0.5 - bumperFront;
    scene.updateRobotSensors(robot);
    expect(robot.sensorFills['sensor-touch-front']).toBeUndefined();
    expect(pressed()).toEqual({ pressed: false });

    // Driving on, the robot stops where the bumper touches the obstacle
    for (let i = 0; i < 30; i++) {
      robot.interpreter.hardwareState.motors.b = { power: 50, angle: 0 };
      robot.interpreter.hardwareState.motors.c = { power: 50, angle: 0 };
      scene.step(1 / 60, 0);
    }
    expect(robot.pose.x + bumperFront).toBeCloseTo(192, 1);
    expect(robot.pose.x + bumperFront).toBeLessThanOrEqual(192);
    expect(robot.sensorFills['sensor-touch-front']).toBe('#ff0000');
    expect(pressed()).toEqual({ pressed: true });

    robot.pose.x = 56;
    scene.updateRobotSensors(robot);
    expect(robot.sensorFills['sensor-touch-front']).toBeUndefined();
  });

  it('casts a fan of ultrasonic rays and reads the nearest hit of any of them', () => {
    const ev3Manifest = getRequiredPlatformManifest('ev3dev');
    const scene = new SimulationScene();
    const robot = scene.addRobot({
      manifest: ev3Manifest,
      configuration: ev3Manifest.presetConfigurations[0].configuration,
      bytecode: { ops: [{ opc: C.STOP }] },
      initialPose: { x: 56, y: 100, thetaRad: 0 },
    });
    const mount = robot.activeSensorMounts.find((m) => m.componentType === 'ULTRASONIC');
    if (!mount) throw new Error('no ultrasonic sensor');
    const distance = () => robot.interpreter.hardwareState.sensors[mount.port]?.ultrasonic?.values;

    // Sensor at (66, 100), obstacle spans y = 72..108 from x = 192
    robot.pose.x = 66 - mount.localOffsetX;
    robot.pose.y = 100 - mount.localOffsetY;
    scene.updateRobotSensors(robot);
    expect(robot.ultrasonicBeams).toHaveLength(1);
    const beam = robot.ultrasonicBeams[0];
    expect(beam.port).toBe(mount.port);
    expect(beam.origin.x).toBeCloseTo(66, 5);
    expect(beam.origin.y).toBeCloseTo(100, 5);
    expect(beam.rayEnds).toHaveLength(5);
    expect(beam.rayEnds).toContain(beam.nearestHit);
    expect(beam.nearestHit?.x).toBeCloseTo(192, 5);
    expect(beam.nearestHit?.y).toBeCloseTo(100, 5);
    expect(distance()).toEqual({ distance: 126, presence: true });

    // Only the +11.25° ray hits, at y = 100 + 126 · tan(11.25°)
    const [obstacle] = scene.obstacles;
    expect(scene.placeObstacle(obstacle, 192, 120)).toBe(true);
    expect(robot.ultrasonicBeams[0].nearestHit?.x).toBeCloseTo(192, 5);
    expect(robot.ultrasonicBeams[0].nearestHit?.y).toBeCloseTo(125.06, 1);
    expect(distance()).toEqual({ distance: 128, presence: true });

    // Without obstacles, all rays end at the sensor range
    scene.obstacles = [];
    scene.updateRobotSensors(robot);
    const { rayEnds, nearestHit } = robot.ultrasonicBeams[0];
    expect(Math.hypot(rayEnds[0].x - 66, rayEnds[0].y - 100)).toBeCloseTo(250, 5);
    expect(rayEnds[2].x).toBeCloseTo(316, 5);
    expect(rayEnds[2].y).toBeCloseTo(100, 5);
    expect(nearestHit).toBeUndefined();
    expect(distance()).toEqual({ distance: 250, presence: false });
  });

  const num = (value: number) => ({ opc: C.EXPR, [C.EXPR]: C.NUM_CONST, [C.VALUE]: value });

  function runToEnd(ops: Array<Record<string, unknown>>, robotId: RobotId = 'ev3dev') {
    const scene = new SimulationScene();
    const robot = scene.addRobot({
      manifest: getRequiredPlatformManifest(robotId),
      configuration: getRequiredPlatformManifest(robotId).presetConfigurations[0].configuration,
      bytecode: { ops: ops as never },
    });
    const start = { ...robot.pose };
    let frames = 0;
    for (; frames < 6000 && !scene.isProgramFinished(); frames++) {
      scene.step(1 / 60, frames * 17);
    }
    return { robot, start, frames };
  }

  it('drives the given distance, then stops and continues the program', () => {
    const { robot, start } = runToEnd([
      num(30),
      num(20),
      { opc: C.DRIVE_ACTION, [C.DRIVE_DIRECTION]: C.FOREWARD, [C.SPEED_ONLY]: false },
      { opc: C.STOP },
    ]);
    expect(robot.interpreter.isTerminated()).toBe(true);
    expect(robot.pose.x - start.x).toBeCloseTo(20, 5);
    expect(robot.interpreter.hardwareState.motors).toMatchObject({
      c: { power: 0 },
      b: { power: 0 },
    });
    // Both wheel motors turned by the distance over the wheel circumference.
    const degrees = (20 / (Math.PI * robot.driveTrain.wheelDiameterCm)) * 360;
    expect(robot.interpreter.hardwareState.motors.c.angle).toBeCloseTo(degrees, 5);
    expect(robot.interpreter.hardwareState.sensors.B.encoder.values.degree).toBeCloseTo(degrees, 5);
  });

  it('drives a robot without wheel encoders for the given time, then stops', () => {
    const { robot, start, frames } = runToEnd(
      [
        num(50),
        num(1000),
        { opc: C.DRIVE_ACTION, [C.DRIVE_DIRECTION]: C.FOREWARD, [C.SPEED_ONLY]: false },
        { opc: C.STOP },
      ],
      'mbot',
    );
    expect(robot.interpreter.isTerminated()).toBe(true);
    // A frame lasts 17 ms.
    expect(frames).toBeGreaterThanOrEqual(59);
    expect(frames).toBeLessThanOrEqual(61);
    expect(robot.pose.x).toBeGreaterThan(start.x + 5);
    expect(
      Object.values(robot.interpreter.hardwareState.motors).map((motor) => motor.power),
    ).toEqual([0, 0]);
  });

  it('turns right by the given angle, then stops and continues the program', () => {
    const { robot, start } = runToEnd([
      num(30),
      num(20),
      { opc: C.TURN_ACTION, [C.TURN_DIRECTION]: C.RIGHT, [C.SPEED_ONLY]: false },
      { opc: C.STOP },
    ]);
    expect(robot.interpreter.isTerminated()).toBe(true);
    // Canvas y points down: turning right (clockwise) increases the heading.
    expect(((robot.pose.thetaRad - start.thetaRad) * 180) / Math.PI).toBeCloseTo(20, 5);
    expect(robot.pose.x).toBeCloseTo(start.x, 5);
    expect(robot.interpreter.hardwareState.motors).toMatchObject({
      c: { power: 0 },
      b: { power: 0 },
    });
  });

  it('reverses a drive with a negative distance and steers a curve for the given distance', () => {
    const { robot, start } = runToEnd([
      num(30),
      num(-10),
      { opc: C.DRIVE_ACTION, [C.DRIVE_DIRECTION]: C.BACKWARD, [C.SPEED_ONLY]: false },
      num(40),
      num(40),
      num(15),
      { opc: C.CURVE_ACTION, [C.DRIVE_DIRECTION]: C.FOREWARD, [C.SPEED_ONLY]: false },
      { opc: C.STOP },
    ]);
    expect(robot.interpreter.isTerminated()).toBe(true);
    expect(robot.pose.x - start.x).toBeCloseTo(25, 5);
    expect(robot.interpreter.hardwareState.motors).toMatchObject({
      c: { power: 0 },
      b: { power: 0 },
    });
  });

  it('spins in place for a curve with opposite wheel speeds until both wheels covered the distance', () => {
    const { robot, start } = runToEnd([
      num(-100),
      num(100),
      num(10),
      { opc: C.CURVE_ACTION, [C.DRIVE_DIRECTION]: C.FOREWARD, [C.SPEED_ONLY]: false },
      { opc: C.STOP },
    ]);
    expect(robot.interpreter.isTerminated()).toBe(true);
    expect(robot.pose.x).toBeCloseTo(start.x, 5);
    // Each wheel travels 10 cm in opposite directions, turning the robot left.
    expect(robot.pose.thetaRad - start.thetaRad).toBeCloseTo(
      -20 / robot.driveTrain.trackWidthCm,
      5,
    );
    expect(robot.interpreter.hardwareState.motors).toMatchObject({
      c: { power: 0 },
      b: { power: 0 },
    });
  });

  it('reports the gyro relative to its last reset while the robot keeps turning', () => {
    const { robot } = runToEnd([
      num(30),
      num(90),
      { opc: C.TURN_ACTION, [C.TURN_DIRECTION]: C.RIGHT, [C.SPEED_ONLY]: false },
      { opc: C.GYRO_SENSOR_RESET, [C.PORT]: '2' },
      num(30),
      num(30),
      { opc: C.TURN_ACTION, [C.TURN_DIRECTION]: C.RIGHT, [C.SPEED_ONLY]: false },
      { opc: C.GET_SAMPLE, [C.PORT]: '2', [C.SENSOR_TYPE]: 'gyro', [C.SENSOR_MODE]: 'angle' },
      { opc: C.VAR_DECLARATION, [C.NAME]: 'angle' },
      { opc: C.STOP },
    ]);
    expect(robot.interpreter.getVariable('angle')).toBe(30);
  });

  it('turns a single motor by rotations or degrees, then stops it and continues the program', () => {
    const { robot, start, frames } = runToEnd([
      num(50),
      num(2),
      {
        opc: C.MOTOR_ON_ACTION,
        [C.PORT]: 'a',
        [C.SPEED_ONLY]: false,
        [C.MOTOR_DURATION]: C.ROTATIONS,
      },
      num(50),
      num(180),
      {
        opc: C.MOTOR_ON_ACTION,
        [C.PORT]: 'a',
        [C.SPEED_ONLY]: false,
        [C.MOTOR_DURATION]: C.DEGREE,
      },
      { opc: C.STOP },
    ]);
    expect(robot.interpreter.isTerminated()).toBe(true);
    // 900° at 50 % power (500°/s) take 1.8 s.
    expect(frames).toBeGreaterThanOrEqual(1.8 * 60);
    expect(frames).toBeLessThanOrEqual(1.8 * 60 + 3);
    expect(robot.interpreter.hardwareState.motors.a.power).toBe(0);
    expect(robot.interpreter.hardwareState.motors.a.angle).toBeCloseTo(900, 5);
    expect(robot.pose).toEqual(start);
  });

  it('turns the wheel when a single motor block drives a drive motor', () => {
    const { robot, start } = runToEnd([
      num(50),
      num(1),
      {
        opc: C.MOTOR_ON_ACTION,
        [C.PORT]: 'b',
        [C.SPEED_ONLY]: false,
        [C.MOTOR_DURATION]: C.ROTATIONS,
      },
      { opc: C.STOP },
    ]);
    expect(robot.driveTrain).toMatchObject({ leftPort: 'c', rightPort: 'b' });
    expect(robot.interpreter.isTerminated()).toBe(true);
    // Only the right wheel turns: the robot turns left by a wheel circumference over the track.
    const circumferenceCm = Math.PI * robot.driveTrain.wheelDiameterCm;
    expect(robot.pose.thetaRad - start.thetaRad).toBeCloseTo(
      -circumferenceCm / robot.driveTrain.trackWidthCm,
      5,
    );
    expect(robot.interpreter.hardwareState.motors.b.power).toBe(0);
  });

  it('keeps turning the wheels when the robot is blocked by a wall', () => {
    const { robot, start } = runToEnd([
      num(100),
      num(1000),
      { opc: C.DRIVE_ACTION, [C.DRIVE_DIRECTION]: C.FOREWARD, [C.SPEED_ONLY]: false },
      { opc: C.STOP },
    ]);
    expect(robot.interpreter.isTerminated()).toBe(true);
    const degrees = (1000 / (Math.PI * robot.driveTrain.wheelDiameterCm)) * 360;
    expect(robot.interpreter.hardwareState.motors.b.angle).toBeCloseTo(degrees, 5);
    // The robot stopped at the wall on the right, far short of 10 m.
    expect(robot.pose.x).toBeGreaterThan(start.x);
    expect(robot.pose.x - start.x).toBeLessThan(300);
  });

  it('places a dragged robot only where it does not collide, keeping its odometry', () => {
    const manifest = getRequiredPlatformManifest('ev3dev');
    const scene = new SimulationScene();
    const robot = scene.addRobot({
      manifest,
      configuration: manifest.presetConfigurations[0].configuration,
      bytecode: { ops: [{ opc: C.STOP }] },
      initialPose: { x: 56, y: 100, thetaRad: 0 },
    });
    scene.setPenDown(true);

    expect(scene.robotAt(50, 102)).toBe(robot);
    expect(scene.robotAt(120, 120)).toBeUndefined();

    const obs = scene.obstacles[0];
    expect(scene.placeRobot(robot, obs.x + obs.width / 2, obs.y + obs.height / 2)).toBe(false);
    expect(scene.placeRobot(robot, 2, 100)).toBe(false);
    expect(robot.pose).toMatchObject({ x: 56, y: 100 });

    expect(scene.placeRobot(robot, 80, 40)).toBe(true);
    expect(robot.pose).toMatchObject({ x: 80, y: 40 });
    // The trail continues with a new line where the robot was put down.
    expect(robot.trail).toEqual([[{ x: 80, y: 40 }]]);
    expect(robot.odometryOrigin).toMatchObject({ x: 80, y: 40 });
  });

  it('draws the whole path only while the pen is down', () => {
    const manifest = getRequiredPlatformManifest('ev3dev');
    const scene = new SimulationScene();
    const robot = scene.addRobot({
      manifest,
      configuration: manifest.presetConfigurations[0].configuration,
      bytecode: { ops: [{ opc: C.STOP }] },
      initialPose: { x: 56, y: 100, thetaRad: 0 },
    });
    const drive = (power: number, frames: number) => {
      robot.interpreter.hardwareState.motors.b = { power, angle: 0 };
      robot.interpreter.hardwareState.motors.c = { power, angle: 0 };
      for (let i = 0; i < frames; i++) scene.step(1 / 60, 0);
    };

    expect(scene.penDown).toBe(false);
    drive(30, 30);
    expect(robot.trail).toEqual([]);

    scene.setPenDown(true);
    const penDownAt = robot.pose.x;
    drive(30, 600);
    expect(robot.trail).toHaveLength(1);
    const line = robot.trail[0];
    expect(line[0].x).toBeCloseTo(penDownAt, 5);
    expect(line[line.length - 1].x).toBeCloseTo(robot.pose.x, 5);
    // Nothing of a long path is dropped.
    expect(robot.pose.x - penDownAt).toBeGreaterThan(100);

    scene.setPenDown(false);
    drive(-30, 30);
    expect(robot.trail).toHaveLength(1);
    scene.setPenDown(true);
    expect(robot.trail).toHaveLength(2);
  });

  it('collides as the chassis outline rotated with the robot', () => {
    const manifest = getRequiredPlatformManifest('ev3dev');
    const scene = new SimulationScene();
    scene.obstacles = [{ id: 'box', x: 192, y: 72, width: 36, height: 36, color: '#000' }];
    const robot = scene.addRobot({
      manifest,
      configuration: manifest.presetConfigurations[0].configuration,
      bytecode: { ops: [{ opc: C.STOP }] },
    });
    const front = Math.max(...robot.footprint.map((p) => p.x));

    // Just clear of the obstacle's left side, but hitting it when turned by 45°
    const x = 192 - front - 0.2;
    expect(scene.isPoseFree(robot, { x, y: 90, thetaRad: 0 })).toBe(true);
    expect(scene.isPoseFree(robot, { x, y: 90, thetaRad: Math.PI / 4 })).toBe(false);

    // Facing the obstacle's corner diagonally: the bounding boxes overlap, the shapes don't
    const d = (front + 0.4) / Math.SQRT2;
    expect(scene.isPoseFree(robot, { x: 192 - d, y: 72 - d, thetaRad: Math.PI / 4 })).toBe(true);
  });

  it('places a dragged obstacle only inside the scene and clear of robots and obstacles', () => {
    const manifest = getRequiredPlatformManifest('ev3dev');
    const scene = new SimulationScene();
    const box = (id: string, x: number, y: number, size: number): SimObstacle => ({
      id,
      x,
      y,
      width: size,
      height: size,
      color: '#000',
    });
    const obstacle = box('box', 192, 72, 36);
    scene.obstacles = [obstacle, box('other', 240, 140, 20)];
    scene.addRobot({
      manifest,
      configuration: manifest.presetConfigurations[0].configuration,
      bytecode: { ops: [{ opc: C.STOP }] },
      initialPose: { x: 56, y: 100, thetaRad: 0 },
    });

    expect(scene.obstacleAt(200, 80)).toBe(obstacle);
    expect(scene.obstacleAt(120, 120)).toBeUndefined();

    // Onto the robot, partly out of the scene, or onto the other obstacle
    expect(scene.placeObstacle(obstacle, 48, 92)).toBe(false);
    expect(scene.placeObstacle(obstacle, 300, 40)).toBe(false);
    expect(scene.placeObstacle(obstacle, 224, 120)).toBe(false);
    expect(obstacle).toMatchObject({ x: 192, y: 72 });

    // Next to the other obstacle
    expect(scene.placeObstacle(obstacle, 204, 140)).toBe(true);
    expect(obstacle).toMatchObject({ x: 204, y: 140 });
  });

  it('resizes an obstacle by a corner as a rectangle, keeping the opposite corner', () => {
    const manifest = getRequiredPlatformManifest('ev3dev');
    const scene = new SimulationScene();
    const obstacle: SimObstacle = {
      id: 'box',
      x: 192,
      y: 72,
      width: 36,
      height: 36,
      color: '#000',
    };
    const other: SimObstacle = {
      id: 'other',
      x: 260,
      y: 150,
      width: 20,
      height: 20,
      color: '#000',
    };
    scene.obstacles = [obstacle, other];
    scene.addRobot({
      manifest,
      configuration: manifest.presetConfigurations[0].configuration,
      bytecode: { ops: [{ opc: C.STOP }] },
      initialPose: { x: 56, y: 100, thetaRad: 0 },
    });

    // Corners are found within the radius, clockwise from the top left
    expect(scene.obstacleCornerAt(obstacle, 193, 73, 2)).toBe(0);
    expect(scene.obstacleCornerAt(obstacle, 228, 108, 2)).toBe(2);
    expect(scene.obstacleCornerAt(obstacle, 191, 109, 2)).toBe(3);
    expect(scene.obstacleCornerAt(obstacle, 210, 90, 2)).toBeUndefined();

    // Bottom right corner: the top left corner stays
    expect(scene.resizeObstacle(obstacle, 2, 242, 92)).toBe(true);
    expect(obstacle).toMatchObject({ x: 192, y: 72, width: 50, height: 20 });

    // Top left corner past the bottom right one: the minimum size, still left of the fixed corner
    expect(scene.resizeObstacle(obstacle, 0, 260, 120)).toBe(true);
    expect(obstacle).toMatchObject({
      x: 242 - MIN_OBSTACLE_SIZE_CM,
      y: 92 - MIN_OBSTACLE_SIZE_CM,
      width: MIN_OBSTACLE_SIZE_CM,
      height: MIN_OBSTACLE_SIZE_CM,
    });

    // Top right corner beyond the scene: clamped to the scene's edge
    expect(scene.resizeObstacle(obstacle, 1, 400, -10)).toBe(true);
    expect(obstacle).toMatchObject({ x: 238, y: 0, width: 82, height: 92 });

    // Onto the robot or the other obstacle: refused
    expect(scene.resizeObstacle(obstacle, 3, 50, 110)).toBe(false);
    expect(scene.resizeObstacle(obstacle, 2, 320, 160)).toBe(false);
    expect(obstacle).toMatchObject({ x: 238, y: 0, width: 82, height: 92 });
  });

  it('sizes and lays out the scene by its background', () => {
    const manifest = getRequiredPlatformManifest('ev3dev');
    const scene = new SimulationScene(SIM_BACKGROUNDS.simple);
    expect(scene.background).toBe(SIM_BACKGROUNDS.simple);
    expect(scene.width).toBe(243.33);
    expect(scene.height).toBe(153.33);
    // One obstacle of 1/9 of the scene width, near the lower right corner
    expect(scene.obstacles).toHaveLength(1);
    const [obs] = scene.obstacles;
    expect(obs.width).toBeCloseTo(scene.width / 9, 5);
    expect(obs.x + obs.width).toBeLessThanOrEqual(scene.width);
    expect(obs.y + obs.height).toBeLessThanOrEqual(scene.height);

    const robot = scene.addRobot({
      manifest,
      configuration: manifest.presetConfigurations[0].configuration,
      bytecode: { ops: [{ opc: C.STOP }] },
    });
    // Where the legacy lab starts robots: 140 px from the background's corner, at 3 px per cm
    expect(robot.pose).toEqual({ x: 140 / 3, y: 140 / 3, thetaRad: 0 });
    expect(scene.isPoseFree(robot, robot.pose)).toBe(true);

    // The Edison starts closer to the corner, as in the legacy lab
    const edison = getRequiredPlatformManifest('edisonv2');
    const edisonScene = new SimulationScene(SIM_BACKGROUNDS.simple_edison);
    const edisonRobot = edisonScene.addRobot({
      manifest: edison,
      configuration: edison.presetConfigurations[0].configuration,
      bytecode: { ops: [{ opc: C.STOP }] },
    });
    expect(edisonRobot.pose).toEqual({ x: 50 / 3, y: 50 / 3, thetaRad: 0 });
    expect(edisonScene.isPoseFree(edisonRobot, edisonRobot.pose)).toBe(true);
  });

  it('starts every robot clear of the obstacle on each of its backgrounds', () => {
    for (const manifest of ALL_ROBOT_PLATFORMS.filter((m) => m.hasSimulation)) {
      for (const background of simBackgroundsFor(manifest)) {
        const scene = new SimulationScene(background);
        const robot = scene.addRobot({
          manifest,
          configuration: manifest.presetConfigurations[0].configuration,
          bytecode: { ops: [{ opc: C.STOP }] },
        });
        expect(scene.isPoseFree(robot, robot.pose), `${manifest.id} on ${background.id}`).toBe(
          true,
        );
      }
    }
  });

  it('ignores prototype keys on VM image shifts, math constants, timers, and hardware state', () => {
    const { robot } = runToEnd([
      { opc: C.EXPR, [C.EXPR]: C.IMAGE_CONST, [C.VALUE]: [[9]] },
      num(1),
      { opc: C.IMAGE_SHIFT_ACTION, [C.DIRECTION]: 'toString' },
      { opc: C.EXPR, [C.EXPR]: C.MATH_CONST, [C.VALUE]: 'constructor' },
      { opc: C.GET_SAMPLE, [C.SENSOR_TYPE]: 'timer', [C.PORT]: 'toString' },
      { opc: C.LED_ACTION, [C.PORT]: '__proto__', [C.MODE]: 'on' },
      { opc: C.STOP },
    ]);
    expect(robot.interpreter.isTerminated()).toBe(true);
    expect(
      Object.prototype.hasOwnProperty.call(
        robot.interpreter.hardwareState.actions.leds,
        '__proto__',
      ),
    ).toBe(false);
  });
});
