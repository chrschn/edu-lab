import type {
  ChassisSvgAsset,
  ComponentType,
  ConfigurationModel,
  RobotPluginManifest,
  StackMachineProgram,
  SvgAnchorContract,
} from '@edulab/protocol';
import { C, isOfType } from '@edulab/protocol';
import type { ChassisGeometry, SimBackground } from '@edulab/platforms';
import {
  assignSensorElements,
  configuredLedMatrix,
  resolveChassis,
  unusedSensorElementIds,
} from '@edulab/platforms';
import type { InterpreterOptions, SensorValue, SimDriveTrain } from '../vm/interpreter.js';
import { motorDegPerSec, resolveDriveTrain, robotDrives } from './drive_train.js';
import type { Point, SimRobotFootprint } from './geometry.js';
import {
  chassisFootprint,
  convexPolygonsDisjoint,
  insideConvexPolygon,
  placeFootprint,
  rectCorners,
  slabInterval,
} from './geometry.js';
import type { GroundRgbSampler, Rgb } from './ground_color.js';
import { lightPercent, paletteColor, senseColor, sensedColorValue } from './ground_color.js';
import { setSensorValues, StackMachineInterpreter } from '../vm/interpreter.js';
import { robotSound } from './sounds.js';
import type { SimGestureEvent, SimGestures, SimHubOrientation } from './gestures.js';
import { GESTURE_EVENT_MS, gestureValues, hubTilt } from './gestures.js';
import type { SimIrRemote, SimIrRemoteButton } from './ir_remote.js';
import { irRemoteValues } from './ir_remote.js';
import type { SimBoardInputs, SimPinInput } from './board_inputs.js';
import {
  boardPinPorts,
  defaultBoardInputs,
  pinInput,
  simulatesBoard,
  writeBoardSensors,
} from './board_inputs.js';

/** Start position of robots on a background, in cm from its top and left edge. */
// The legacy lab's 150 px, minus its 10 px margin around the background, at 3 px per cm.
const BACKGROUND_START_CM = 140 / 3;

/** Radius of the floor spot a color or line sensor sees, in cm. */
const GROUND_SENSOR_RADIUS_CM = 1;

/** Reflected light in percent below which a line sensor sees a line. */
const LINE_LIGHT_THRESHOLD = 50;

/**
 * The sides of a two-sided line follower, as the slots that programs read them by, with the
 * sideways offset of their sensor from the middle in cm (negative is left) and the suffix of
 * their element IDs in the chassis SVG.
 */
const LINE_SIDES: ReadonlyArray<readonly [slot: string, offsetCm: number, suffix: string]> = [
  ['1', -0.75, '-left'],
  ['2', 0.75, '-right'],
];

/** Fills of a line follower's side that sees a line, and one that doesn't. */
const LINE_SEEN_FILL = '#000000';
const NO_LINE_FILL = '#ffffff';

const WHITE: Rgb = [255, 255, 255];

/** The values of the colour blocks of a robot, i.e. its colour picker presets. */
function colourPalette(manifest: RobotPluginManifest): string[] {
  return manifest.programmingBlocks.flatMap((p) => {
    const hex = p.blockType === 'robColour_picker' ? p.defaultFields?.COLOUR : undefined;
    return typeof hex === 'string' ? [hex] : [];
  });
}

export interface SimObstacle {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  color: string;
}

/** Axis-aligned rectangle in scene coordinates (cm). */
interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Corner of a rectangular obstacle, clockwise from the top left. */
export type ObstacleCorner = 0 | 1 | 2 | 3;

const OBSTACLE_CORNERS: readonly ObstacleCorner[] = [0, 1, 2, 3];

/** Fill color of obstacles. */
export const DEFAULT_OBSTACLE_COLOR = '#33B8CA';

/** Smallest width and height an obstacle can be resized to, in cm. */
export const MIN_OBSTACLE_SIZE_CM = 4;

/** Corners of `obstacle` in scene coordinates, indexed by {@link ObstacleCorner}. */
export function obstacleCorners(obstacle: SimObstacle): Point[] {
  return rectCorners(obstacle);
}

export interface ActiveSvgSensorMount {
  port: string;
  componentType: string;
  svgElementId: string;
  fillElementId: string;
  localOffsetX: number;
  localOffsetY: number;
  localAngleRad: number;
  outline?: SimRobotFootprint;
}

/** Range of distance sensors in cm. */
const DISTANCE_SENSOR_RANGE_CM = 250;
/** Highest distance of an EV3 infrared sensor, a relative 0–100. */
const IR_BEACON_RANGE = 100;
/** The colour sensor's relative distance reaches 100 % at this distance, in cm. */
const COLOUR_DISTANCE_RANGE_CM = 10;

/** Ray directions relative to an ultrasonic sensor's heading, modeling its sound cone. */
const ULTRASONIC_RAY_ANGLES_RAD = [-Math.PI / 8, -Math.PI / 16, 0, Math.PI / 16, Math.PI / 8];

/** Rays of an ultrasonic sensor in scene coordinates; it reads the distance to `nearestHit`. */
export interface SimUltrasonicBeam {
  port: string;
  origin: Point;
  rayEnds: Point[];
  nearestHit?: Point;
}

export interface SimRobotPose {
  x: number;
  y: number;
  thetaRad: number;
}

export interface SimRobotInstance {
  id: string;
  name: string;
  manifest: RobotPluginManifest;
  configuration: ConfigurationModel;
  chassis: ChassisSvgAsset;
  chassisGeometry: ChassisGeometry;
  footprint: SimRobotFootprint;
  activeSensorMounts: ActiveSvgSensorMount[];
  hiddenSensorElementIds: string[];
  ultrasonicBeams: SimUltrasonicBeam[];
  sensorFills: Record<string, string>;
  pose: SimRobotPose;
  odometryOrigin: SimRobotPose;
  driveTrain: SimDriveTrain;
  /** Values of the robot's colour blocks, which color sensor readings must match. */
  colourPalette: string[];
  interpreter: StackMachineInterpreter;
  pressedKeys: Set<string>;
  irRemote: SimIrRemote;
  gestures: SimGestures;
  boardInputs: SimBoardInputs;
  /** The heading at the last sensor update, for the gyro's rate. */
  lastHeading?: { deg: number; atMs: number };
  trail: Array<Array<{ x: number; y: number }>>;
}

/** Component types of buttons, which the program reads as `keys` sensor. */
const KEY_COMPONENT_TYPES: readonly ComponentType[] = ['KEYS'];

function interpreterOptions(
  manifest: RobotPluginManifest,
  configuration: ConfigurationModel,
): InterpreterOptions {
  return {
    matrixDisplay: configuredLedMatrix(manifest, configuration),
    // Hubs with a motion sensor report the heading from -180 to 180 degrees.
    signedGyroAngle: manifest.codegen.features?.includes('imu-gestures') ?? false,
    timedMotors: manifest.codegen.features?.includes('timed-motors') ?? false,
    integersOnly: manifest.codegen.integersOnly ?? false,
    sound: (file) => robotSound(manifest.codegen.runtime, file),
  };
}

/** A coasting motor's power falls to 1/e of its value within this time, in seconds. */
const COAST_TIME_CONSTANT_S = 0.15;

/** Below this power in percent, a coasting motor stands still. */
const COAST_STOP_POWER = 1;

const TRAIL_POINT_SPACING_CM = 0.5;

/** Fill of a pressed touch sensor. */
const PRESSED_TOUCH_FILL = '#ff0000';

/** Fill of a color sensor that detects no color of the robot's colour palette: 50% grey. */
const UNKNOWN_COLOR_FILL = '#808080';

/** Gap in cm up to which a touch sensor counts as touching an obstacle or wall. */
const CONTACT_TOLERANCE_CM = 0.2;

/** Halvings when searching how far a blocked move can go, which brings it within contact. */
const CONTACT_SEARCH_STEPS = 16;

/** The configured sensors' SVG elements with their measured placement, and the unused ones. */
function resolveActiveSvgSensors(
  config: ConfigurationModel,
  contract: SvgAnchorContract,
  geometry: ChassisGeometry,
): {
  activeSensorMounts: ActiveSvgSensorMount[];
  hiddenSensorElementIds: string[];
} {
  const activeSensorMounts = assignSensorElements(config, contract).map(
    ({ port, componentType, svgElementId }): ActiveSvgSensorMount => {
      const placement = geometry.sensors[svgElementId];
      if (!placement) {
        throw new Error(
          `No measured position for sensor element "${svgElementId}"; run \`pnpm run generate:svg\`.`,
        );
      }
      return {
        port,
        componentType,
        svgElementId,
        fillElementId: placement.indicatorId ?? svgElementId,
        localOffsetX: placement.forward,
        localOffsetY: placement.right,
        localAngleRad: placement.headingRad ?? 0,
        outline: placement.outline?.map(([forward, right]) => ({ x: forward, y: right })),
      };
    },
  );
  return { activeSensorMounts, hiddenSensorElementIds: unusedSensorElementIds(config, contract) };
}

/** The 2D simulation of robots on a floor with obstacles, in cm with y pointing down. */
export class SimulationScene {
  readonly background?: SimBackground;
  /** Size in cm; without a background, a plain white floor. */
  width = 320;
  height = 200;
  obstacles: SimObstacle[] = [
    { id: 'obs-1', x: 192, y: 72, width: 36, height: 36, color: DEFAULT_OBSTACLE_COLOR },
  ];
  robots: SimRobotInstance[] = [];
  /** Reads the background image, which color and line sensors see. */
  groundSampler?: GroundRgbSampler;
  penDown = false;
  programSeconds = 0;

  constructor(background?: SimBackground) {
    if (!background) return;
    this.background = background;
    this.width = background.widthCm;
    this.height = background.heightCm;
    // A square obstacle of 1/9 of the scene width, near the lower right corner
    const size = this.width / 9;
    this.obstacles = [
      {
        id: 'obs-1',
        x: (this.width * 7) / 9,
        y: Math.max(0, this.height - (this.width * 2) / 9),
        width: size,
        height: size,
        color: DEFAULT_OBSTACLE_COLOR,
      },
    ];
  }

  /** Where a robot of `manifest` starts unless a pose is given. */
  defaultRobotPose(manifest?: Pick<RobotPluginManifest, 'simStartPosCm'>): SimRobotPose {
    const start = manifest?.simStartPosCm ?? BACKGROUND_START_CM;
    return this.background ? { x: start, y: start, thetaRad: 0 } : { x: 56, y: 100, thetaRad: 0 };
  }

  addRobot(params: {
    id?: string;
    name?: string;
    manifest: RobotPluginManifest;
    configuration: ConfigurationModel;
    bytecode: StackMachineProgram;
    initialPose?: SimRobotPose;
  }): SimRobotInstance {
    const preset = params.manifest.presetConfigurations.find(
      (p) => p.id === params.configuration.presetId,
    );
    const { asset: chassis, geometry } = resolveChassis(
      params.manifest,
      params.configuration.presetId,
    );

    const { activeSensorMounts, hiddenSensorElementIds } = resolveActiveSvgSensors(
      params.configuration,
      chassis.ids,
      geometry,
    );

    const driveTrain = resolveDriveTrain(params.configuration, preset?.configuration);
    const pose = params.initialPose ?? this.defaultRobotPose(params.manifest);
    const robot: SimRobotInstance = {
      id: params.id ?? `robot-${this.robots.length + 1}`,
      name: params.name ?? params.manifest.displayName,
      manifest: params.manifest,
      configuration: params.configuration,
      chassis,
      chassisGeometry: geometry,
      footprint: chassisFootprint(geometry),
      activeSensorMounts,
      hiddenSensorElementIds,
      ultrasonicBeams: [],
      sensorFills: {},
      pose,
      odometryOrigin: { ...pose },
      driveTrain,
      colourPalette: colourPalette(params.manifest),
      interpreter: new StackMachineInterpreter(
        params.bytecode,
        undefined,
        driveTrain,
        interpreterOptions(params.manifest, params.configuration),
      ),
      pressedKeys: new Set(),
      irRemote: { channel: 1, pressed: new Set() },
      gestures: { orientation: 'front', eventUntilMs: {} },
      boardInputs: defaultBoardInputs(),
      trail: [],
    };

    this.robots.push(robot);
    this.updateRobotSensors(robot);
    return robot;
  }

  /** Puts the pen of all robots down (`true`) or lifts it. */
  setPenDown(down: boolean): void {
    if (down === this.penDown) return;
    this.penDown = down;
    if (down) this.robots.forEach((robot) => this.startTrailLine(robot));
  }

  /** Starts a new trail line of `robot` at its current position, if the pen is down. */
  private startTrailLine(robot: SimRobotInstance): void {
    if (!this.penDown) return;
    const last = robot.trail.at(-1);
    if (last?.length === 1) last.pop(); // A lone point draws nothing
    if (last?.length === 0) robot.trail.pop();
    robot.trail.push([{ x: robot.pose.x, y: robot.pose.y }]);
  }

  /** Gives every robot a fresh interpreter that runs `bytecode` from the beginning. */
  restartProgram(bytecode: StackMachineProgram): void {
    this.programSeconds = 0;
    for (const robot of this.robots) {
      robot.interpreter = new StackMachineInterpreter(
        bytecode,
        undefined,
        robot.driveTrain,
        interpreterOptions(robot.manifest, robot.configuration),
      );
      robot.odometryOrigin = { ...robot.pose };
      this.updateKeySensors(robot);
      this.updateBoardSensors(robot);
    }
  }

  /** Presses or releases the button `port` of `robot`. */
  setKeyPressed(robot: SimRobotInstance, port: string, pressed: boolean): void {
    if (pressed) robot.pressedKeys.add(port);
    else robot.pressedKeys.delete(port);
    this.updateKeySensors(robot);
  }

  /** Sets the channel of the IR remote of `robot`, or presses or releases one of its buttons. */
  setIrRemote(
    robot: SimRobotInstance,
    change: { channel: number } | { button: SimIrRemoteButton; pressed: boolean },
  ): void {
    if ('channel' in change) robot.irRemote.channel = change.channel;
    else if (change.pressed) robot.irRemote.pressed.add(change.button);
    else robot.irRemote.pressed.delete(change.button);
    this.updateIrRemoteSensors(robot);
  }

  /** Writes the buttons of the IR remote to each infrared sensor of a robot that reads them. */
  private updateIrRemoteSensors(robot: SimRobotInstance): void {
    if (!robot.manifest.codegen.features?.includes('infrared-remote')) return;
    const values = irRemoteValues(robot.irRemote);
    for (const comp of Object.values(robot.configuration.components)) {
      if (isOfType(comp, ['INFRARED'])) {
        const port = comp.connections.PORT || comp.name;
        setSensorValues(robot.interpreter.hardwareState, port, C.IRREMOTE, values);
      }
    }
  }

  /** Sets some of the readings of the board's built-in sensors. */
  setBoardInputs(robot: SimRobotInstance, inputs: Partial<Omit<SimBoardInputs, 'pins'>>): void {
    Object.assign(robot.boardInputs, inputs);
    this.updateBoardSensors(robot);
  }

  /** Sets the voltage on pin `port` of the board, or whether a finger touches it. */
  setPinInput(robot: SimRobotInstance, port: string, input: Partial<SimPinInput>): void {
    robot.boardInputs.pins[port] = { ...pinInput(robot.boardInputs, port), ...input };
    this.updateBoardSensors(robot);
  }

  /** Writes the readings of the board's built-in sensors, if `robot` is shown as a board. */
  private updateBoardSensors(robot: SimRobotInstance): void {
    if (simulatesBoard(robot)) {
      writeBoardSensors(robot.interpreter.hardwareState, robot.boardInputs, boardPinPorts(robot));
    }
  }

  /** Lays the hub of `robot` with the side up. */
  setHubOrientation(robot: SimRobotInstance, orientation: SimHubOrientation): void {
    robot.gestures.orientation = orientation;
  }

  /** Makes the hub of `robot` sense the gesture for a moment. */
  triggerGesture(robot: SimRobotInstance, event: SimGestureEvent, nowMs = Date.now()): void {
    robot.gestures.eventUntilMs[event] = nowMs + GESTURE_EVENT_MS;
  }

  /** Writes the state of the configured and of the pressed buttons of `robot`. */
  private updateKeySensors(robot: SimRobotInstance): void {
    const ports = new Set(robot.pressedKeys);
    for (const comp of Object.values(robot.configuration.components)) {
      if (isOfType(comp, KEY_COMPONENT_TYPES)) ports.add(comp.name);
    }
    for (const port of ports) {
      setSensorValues(robot.interpreter.hardwareState, port, C.KEYS, {
        pressed: robot.pressedKeys.has(port),
      });
    }
    setSensorValues(robot.interpreter.hardwareState, C.ANY, C.KEYS, {
      pressed: robot.pressedKeys.size > 0,
    });
  }

  /** Ends the program of every robot where it is, as the Stop button does. */
  stopProgram(): void {
    for (const robot of this.robots) robot.interpreter.stop();
  }

  /** Whether `robot` at `pose` stays inside the scene and clear of all obstacles. */
  isPoseFree(robot: SimRobotInstance, pose: SimRobotPose): boolean {
    const outline = placeFootprint(robot.footprint, pose);
    if (outline.some((p) => p.x < 0 || p.x > this.width || p.y < 0 || p.y > this.height))
      return false;
    return this.obstacles.every((obs) => convexPolygonsDisjoint(outline, rectCorners(obs)));
  }

  /** The topmost robot whose chassis covers the scene point (`x`, `y`), if any. */
  robotAt(x: number, y: number): SimRobotInstance | undefined {
    for (let i = this.robots.length - 1; i >= 0; i--) {
      const robot = this.robots[i];
      if (insideConvexPolygon({ x, y }, placeFootprint(robot.footprint, robot.pose))) return robot;
    }
    return undefined;
  }

  /** Moves `robot` by hand to (`x`, `y`), unless it would collide there. */
  placeRobot(robot: SimRobotInstance, x: number, y: number): boolean {
    if (!this.isPoseFree(robot, { x, y, thetaRad: robot.pose.thetaRad })) return false;
    // Like lifting a real robot: odometry stays, and the trail starts a new line.
    robot.odometryOrigin.x += x - robot.pose.x;
    robot.odometryOrigin.y += y - robot.pose.y;
    robot.pose.x = x;
    robot.pose.y = y;
    this.startTrailLine(robot);
    this.updateRobotSensors(robot);
    return true;
  }

  /** The topmost obstacle covering the scene point (`x`, `y`), if any. */
  obstacleAt(x: number, y: number): SimObstacle | undefined {
    for (let i = this.obstacles.length - 1; i >= 0; i--) {
      const obs = this.obstacles[i];
      if (x >= obs.x && x <= obs.x + obs.width && y >= obs.y && y <= obs.y + obs.height) return obs;
    }
    return undefined;
  }

  /** Moves `obstacle` by hand to the top-left corner (`x`, `y`), unless it would collide there. */
  placeObstacle(obstacle: SimObstacle, x: number, y: number): boolean {
    return this.setObstacleRect(obstacle, { x, y, width: obstacle.width, height: obstacle.height });
  }

  /** The corner of `obstacle` within `radius` of the scene point (`x`, `y`), if any. */
  obstacleCornerAt(
    obstacle: SimObstacle,
    x: number,
    y: number,
    radius: number,
  ): ObstacleCorner | undefined {
    let found: ObstacleCorner | undefined;
    let foundDist = radius;
    const points = obstacleCorners(obstacle);
    for (const corner of OBSTACLE_CORNERS) {
      const dist = Math.hypot(points[corner].x - x, points[corner].y - y);
      if (dist <= foundDist) {
        found = corner;
        foundDist = dist;
      }
    }
    return found;
  }

  /** Resizes `obstacle` by hand by moving its `corner` to (`x`, `y`), unless it would collide. */
  resizeObstacle(obstacle: SimObstacle, corner: ObstacleCorner, x: number, y: number): boolean {
    const px = Math.min(Math.max(x, 0), this.width);
    const py = Math.min(Math.max(y, 0), this.height);
    // Direction in which the dragged corner lies from the fixed opposite one
    const dirX = corner === 1 || corner === 2 ? 1 : -1;
    const dirY = corner === 2 || corner === 3 ? 1 : -1;
    const fixedX = dirX > 0 ? obstacle.x : obstacle.x + obstacle.width;
    const fixedY = dirY > 0 ? obstacle.y : obstacle.y + obstacle.height;
    // Not below the minimum size, even past the opposite corner.
    const width = Math.max(MIN_OBSTACLE_SIZE_CM, dirX * (px - fixedX));
    const height = Math.max(MIN_OBSTACLE_SIZE_CM, dirY * (py - fixedY));
    return this.setObstacleRect(obstacle, {
      x: dirX > 0 ? fixedX : fixedX - width,
      y: dirY > 0 ? fixedY : fixedY - height,
      width,
      height,
    });
  }

  /** Gives `obstacle` the position and size of `rect`, unless it would collide there. */
  private setObstacleRect(obstacle: SimObstacle, rect: Rect): boolean {
    const { x, y, width, height } = rect;
    if (x < 0 || y < 0 || x + width > this.width || y + height > this.height) return false;
    const corners = rectCorners(rect);
    const hitsRobot = this.robots.some(
      (robot) => !convexPolygonsDisjoint(placeFootprint(robot.footprint, robot.pose), corners),
    );
    if (hitsRobot) return false;
    const hitsObstacle = this.obstacles.some(
      (other) =>
        other !== obstacle &&
        x < other.x + other.width &&
        x + width > other.x &&
        y < other.y + other.height &&
        y + height > other.y,
    );
    if (hitsObstacle) return false;
    Object.assign(obstacle, { x, y, width, height });
    // Distances and touch readings may have changed.
    this.robots.forEach((robot) => this.updateRobotSensors(robot));
    return true;
  }

  /** Whether the programs of all robots have run to their end. */
  isProgramFinished(): boolean {
    return this.robots.every((robot) => robot.interpreter.isTerminated());
  }

  /** Advances the sensors, programs, and motion by `dtSeconds`. */
  step(dtSeconds = 1 / 60, nowMs = Date.now()): void {
    if (!this.isProgramFinished()) this.programSeconds += dtSeconds;
    for (const robot of this.robots) {
      this.updateRobotSensors(robot, nowMs);
      robot.interpreter.stepFrame(nowMs);
      const rotations = this.turnMotors(robot, dtSeconds);
      const moved = this.moveRobot(robot, rotations);
      this.stallUnregulatedWheels(robot, rotations, moved);
    }
  }

  /**
   * Unregulated drive motors run at their power, so what blocks the robot stops them; regulated
   * ones keep their speed, and their wheels slip.
   */
  private stallUnregulatedWheels(
    robot: SimRobotInstance,
    rotations: Record<string, number>,
    moved: number,
  ): void {
    if (moved >= 1) return;
    const { motors } = robot.interpreter.hardwareState;
    for (const port of [robot.driveTrain.leftPort, robot.driveTrain.rightPort]) {
      const motor = motors[port];
      if (motor && motor.regulated === false) motor.angle -= (rotations[port] ?? 0) * (1 - moved);
    }
  }

  /** Turns every motor by its power for `dtSeconds`; returns their rotations in degrees. */
  private turnMotors(robot: SimRobotInstance, dtSeconds: number): Record<string, number> {
    const rotations: Record<string, number> = {};
    for (const [port, motor] of Object.entries(robot.interpreter.hardwareState.motors)) {
      let degrees = motorDegPerSec(motor.power) * dtSeconds;
      if (motor.coasting) {
        motor.power *= Math.exp(-dtSeconds / COAST_TIME_CONSTANT_S);
        if (Math.abs(motor.power) < COAST_STOP_POWER) {
          motor.power = 0;
          delete motor.coasting;
        }
      }
      if (motor.target !== undefined) {
        // Stop at the target of the motion block.
        if (Math.abs(degrees) >= motor.target) {
          degrees = Math.sign(degrees) * motor.target;
          motor.power = 0;
          delete motor.target;
        } else {
          motor.target -= Math.abs(degrees);
        }
      }
      motor.angle += degrees;
      rotations[port] = degrees;
    }
    return rotations;
  }

  /** Moves the robot by the rotation of its wheel motors; returns the share of the move made. */
  private moveRobot(robot: SimRobotInstance, rotations: Record<string, number>): number {
    if (!robotDrives(robot)) return 1;
    const { leftPort, rightPort, wheelDiameterCm, trackWidthCm } = robot.driveTrain;
    const wheelCm = (port: string) => ((rotations[port] ?? 0) / 360) * Math.PI * wheelDiameterCm;
    const leftCm = wheelCm(leftPort);
    const rightCm = wheelCm(rightPort);
    if (leftCm === 0 && rightCm === 0) return 1;

    // Canvas y points down, so a positive change of heading turns clockwise (to the right).
    const deltaTheta = (leftCm - rightCm) / Math.max(trackWidthCm, 1);
    const forwardCm = (leftCm + rightCm) / 2;
    const start = { ...robot.pose };
    // The pose after the fraction `t` of this move
    const poseAt = (t: number): SimRobotPose => {
      const heading = start.thetaRad + (deltaTheta * t) / 2;
      return {
        x: start.x + forwardCm * t * Math.cos(heading),
        y: start.y + forwardCm * t * Math.sin(heading),
        thetaRad: start.thetaRad + deltaTheta * t,
      };
    };

    let next = poseAt(1);
    let moved = 1;
    if (!this.isPoseFree(robot, next)) {
      // Blocked: move as far as is free, so the robot ends up touching what blocks it. The wheels
      // still turn.
      let free = 0;
      let blocked = 1;
      for (let i = 0; i < CONTACT_SEARCH_STEPS; i++) {
        const t = (free + blocked) / 2;
        if (this.isPoseFree(robot, poseAt(t))) free = t;
        else blocked = t;
      }
      if (free === 0) {
        // Already touching: only turn on the spot, if that is free.
        if (this.isPoseFree(robot, { ...start, thetaRad: start.thetaRad + deltaTheta })) {
          robot.pose.thetaRad = start.thetaRad + deltaTheta;
        }
        return 0;
      }
      next = poseAt(free);
      moved = free;
    }

    robot.pose.x = next.x;
    robot.pose.y = next.y;
    robot.pose.thetaRad = next.thetaRad;
    this.extendTrail(robot);
    return moved;
  }

  /** Adds the robot's position to its current trail line, if the pen is down. */
  private extendTrail(robot: SimRobotInstance): void {
    if (!this.penDown) return;
    const line = robot.trail.at(-1);
    if (!line) {
      this.startTrailLine(robot);
      return;
    }
    const point = { x: robot.pose.x, y: robot.pose.y };
    // The line ends under the robot. Its end point only becomes fixed once it is far enough
    // from the previous point, which keeps long trails small.
    const previous = line.length > 1 ? line[line.length - 2] : undefined;
    if (
      previous &&
      Math.hypot(point.x - previous.x, point.y - previous.y) < TRAIL_POINT_SPACING_CM
    ) {
      line[line.length - 1] = point;
    } else {
      line.push(point);
    }
  }

  updateRobotSensors(robot: SimRobotInstance, nowMs = Date.now()): void {
    const state = robot.interpreter.hardwareState;
    const cosT = Math.cos(robot.pose.thetaRad);
    const sinT = Math.sin(robot.pose.thetaRad);
    robot.ultrasonicBeams = [];
    robot.sensorFills = {};

    this.updateKeySensors(robot);
    this.updateIrRemoteSensors(robot);

    // Always update Gyro/Compass
    const deg = ((((robot.pose.thetaRad * 180) / Math.PI) % 360) + 360) % 360;
    const [tiltX, tiltY] = hubTilt(robot.gestures.orientation);
    setSensorValues(state, 'NO_PORT', 'gyro', {
      angle: Math.round(deg),
      rate: Math.round(this.turnRate(robot, deg, nowMs)),
      angle_x: tiltX,
      angle_y: tiltY,
      rate_x: 0,
      rate_y: 0,
    });
    setSensorValues(state, 'NO_PORT', C.GESTURE, gestureValues(robot.gestures, nowMs));
    // A board lies still, so its compass shows the heading set by hand.
    if (simulatesBoard(robot)) {
      this.updateBoardSensors(robot);
    } else {
      setSensorValues(state, 'NO_PORT', 'compass', { angle: Math.round(deg) });
      this.updateLightSensors(robot);
    }

    // Odometry in cm and degrees since the start of the program, in canvas orientation.
    const origin = robot.odometryOrigin;
    setSensorValues(state, 'NO_PORT', 'odometry', {
      x: robot.pose.x - origin.x,
      y: robot.pose.y - origin.y,
      theta: ((robot.pose.thetaRad - origin.thetaRad) * 180) / Math.PI,
    });

    // Encoders of the configured motors, under the port names the program uses.
    for (const comp of Object.values(robot.configuration.components)) {
      if (!isOfType(comp, ['MOTOR'])) continue;
      const port = comp.connections.PORT || comp.name;
      const degree = state.motors[port.toLowerCase()]?.angle ?? 0;
      setSensorValues(state, port, 'encoder', {
        degree,
        rotations: degree / 360,
        distance: (degree / 360) * Math.PI * robot.driveTrain.wheelDiameterCm,
      });
    }

    const lineSides = robot.manifest.codegen.features?.includes('line-sides') ?? false;
    const irBeacon = robot.manifest.codegen.features?.includes('infrared-beacon') ?? false;
    for (const mount of robot.activeSensorMounts) {
      const worldX = robot.pose.x + mount.localOffsetX * cosT - mount.localOffsetY * sinT;
      const worldY = robot.pose.y + mount.localOffsetX * sinT + mount.localOffsetY * cosT;
      const worldAngle = robot.pose.thetaRad + mount.localAngleRad;

      if (mount.componentType === 'ULTRASONIC') {
        const beam = this.castUltrasonicBeam(mount.port, worldX, worldY, worldAngle);
        robot.ultrasonicBeams.push(beam);
        const distCm = beam.nearestHit
          ? Math.round(Math.hypot(beam.nearestHit.x - worldX, beam.nearestHit.y - worldY))
          : DISTANCE_SENSOR_RANGE_CM;
        setSensorValues(state, mount.port, 'ultrasonic', {
          distance: distCm,
          presence: distCm < DISTANCE_SENSOR_RANGE_CM,
        });
      } else if (
        mount.componentType === 'COLOR' ||
        mount.componentType === 'HT_COLOR' ||
        mount.componentType === 'INFRARED'
      ) {
        const rgb = this.groundRgbAt(worldX, worldY);
        const sensed = senseColor(rgb);
        const colour = sensedColorValue(sensed, robot.colourPalette);
        if (mount.componentType !== 'INFRARED') {
          const fill = sensed === 'NONE' ? undefined : paletteColor(sensed, robot.colourPalette);
          robot.sensorFills[mount.fillElementId] = fill ?? UNKNOWN_COLOR_FILL;
        }
        const light = Math.round(lightPercent(rgb));
        if (mount.componentType === 'HT_COLOR') {
          setSensorValues(state, mount.port, 'ht_color', {
            colour,
            light,
            rgb: rgb.map(Math.round),
            ambientlight: 0,
          });
        } else {
          const distanceCm = this.raycastDistanceCm(worldX, worldY, worldAngle);
          setSensorValues(state, mount.port, 'color', {
            color: colour,
            colour,
            light,
            rgb: rgb.map(Math.round),
            ambientlight: 0,
            // The channels in percent, as SPIKE reads them.
            redchannel: Math.round(rgb[0] / 2.55),
            greenchannel: Math.round(rgb[1] / 2.55),
            bluechannel: Math.round(rgb[2] / 2.55),
            // The infrared distance of a colour and distance sensor, relative from 0 to 100 %.
            distance: Math.round(
              (100 * Math.min(distanceCm, COLOUR_DISTANCE_RANGE_CM)) / COLOUR_DISTANCE_RANGE_CM,
            ),
          });
          setSensorValues(
            state,
            mount.port,
            'infrared',
            irBeacon
              ? {
                  // A relative 0–100 on the brick, simulated as cm up to 100.
                  distance: Math.min(distanceCm, IR_BEACON_RANGE),
                  // Heading 0 and distance -128 on each of the 4 channels: the scene has no beacons.
                  presence: [0, -128, 0, -128, 0, -128, 0, -128],
                }
              : {
                  distance: distanceCm,
                  line: light < LINE_LIGHT_THRESHOLD ? 1 : 0,
                  light,
                  ...(lineSides ? this.lineSideValues(robot, mount) : {}),
                },
          );
        }
      } else if (mount.componentType === 'TOUCH') {
        const pressed =
          mount.outline !== undefined &&
          this.touchesObstacleOrWall(placeFootprint(mount.outline, robot.pose));
        // Sensors that measure the force are pressed all the way, with full force.
        const values: Record<string, SensorValue> = { pressed };
        if (robot.manifest.codegen.features?.includes('touch-force'))
          values.force = pressed ? 100 : 0;
        setSensorValues(state, mount.port, 'touch', values);
        if (pressed) robot.sensorFills[mount.fillElementId] = PRESSED_TOUCH_FILL;
      }
    }
  }

  /**
   * Whether each side of a two-sided line follower sees a line, as `line_<slot>`; shows them in
   * the chassis SVG.
   */
  private lineSideValues(
    robot: SimRobotInstance,
    mount: ActiveSvgSensorMount,
  ): Record<string, SensorValue> {
    const cosT = Math.cos(robot.pose.thetaRad);
    const sinT = Math.sin(robot.pose.thetaRad);
    const values: Record<string, SensorValue> = {};
    for (const [slot, offsetCm, suffix] of LINE_SIDES) {
      // Sideways in the robot's frame: its x axis points forward, y to the right.
      const localY = mount.localOffsetY + offsetCm;
      const x = robot.pose.x + mount.localOffsetX * cosT - localY * sinT;
      const y = robot.pose.y + mount.localOffsetX * sinT + localY * cosT;
      const seesLine = lightPercent(this.groundRgbAt(x, y)) < LINE_LIGHT_THRESHOLD;
      values[`line_${slot}`] = seesLine;
      robot.sensorFills[`${mount.svgElementId}${suffix}`] = seesLine
        ? LINE_SEEN_FILL
        : NO_LINE_FILL;
    }
    return values;
  }

  /** Writes the ambient light, as set in the robot view, to the robot's light sensors. */
  private updateLightSensors(robot: SimRobotInstance): void {
    const light = robot.boardInputs.lightPercent;
    for (const comp of Object.values(robot.configuration.components)) {
      if (!isOfType(comp, ['LIGHT'])) continue;
      setSensorValues(
        robot.interpreter.hardwareState,
        comp.connections.PORT || comp.name,
        C.LIGHT,
        {
          value: light,
          light,
          ambientlight: light,
        },
      );
    }
  }

  /** How fast the robot turns, in degrees per second, from the heading since the last update. */
  private turnRate(robot: SimRobotInstance, deg: number, nowMs: number): number {
    const last = robot.lastHeading;
    robot.lastHeading = { deg, atMs: nowMs };
    if (!last || nowMs <= last.atMs) return 0;
    // The shorter way round, so that crossing 0° is no jump.
    const delta = ((deg - last.deg + 540) % 360) - 180;
    return (delta * 1000) / (nowMs - last.atMs);
  }

  /** Whether the convex `shape` in scene coordinates touches a wall or an obstacle. */
  private touchesObstacleOrWall(shape: readonly Point[]): boolean {
    const tol = CONTACT_TOLERANCE_CM;
    if (
      shape.some(
        (p) => p.x <= tol || p.y <= tol || p.x >= this.width - tol || p.y >= this.height - tol,
      )
    ) {
      return true;
    }
    return this.obstacles.some(
      (obs) =>
        !convexPolygonsDisjoint(
          shape,
          rectCorners({
            x: obs.x - tol,
            y: obs.y - tol,
            width: obs.width + 2 * tol,
            height: obs.height + 2 * tol,
          }),
        ),
    );
  }

  /** Casts the rays of an ultrasonic sensor at (`x`, `y`) heading `angleRad`. */
  private castUltrasonicBeam(
    port: string,
    x: number,
    y: number,
    angleRad: number,
  ): SimUltrasonicBeam {
    const beam: SimUltrasonicBeam = { port, origin: { x, y }, rayEnds: [] };
    let nearestCm = DISTANCE_SENSOR_RANGE_CM;
    for (const offset of ULTRASONIC_RAY_ANGLES_RAD) {
      const angle = angleRad + offset;
      const lengthCm = this.rayLengthCm(x, y, angle);
      const end = { x: x + lengthCm * Math.cos(angle), y: y + lengthCm * Math.sin(angle) };
      beam.rayEnds.push(end);
      if (lengthCm < nearestCm) {
        nearestCm = lengthCm;
        beam.nearestHit = end;
      }
    }
    return beam;
  }

  private raycastDistanceCm(startX: number, startY: number, angleRad: number): number {
    return Math.round(this.rayLengthCm(startX, startY, angleRad));
  }

  /** Distance in cm to the first wall or obstacle, capped at the sensor range. */
  private rayLengthCm(x: number, y: number, angleRad: number): number {
    const dx = Math.cos(angleRad);
    const dy = Math.sin(angleRad);
    if (x <= 0 || x >= this.width || y <= 0 || y >= this.height) return 0;
    const exitX = dx > 0 ? (this.width - x) / dx : dx < 0 ? -x / dx : Infinity;
    const exitY = dy > 0 ? (this.height - y) / dy : dy < 0 ? -y / dy : Infinity;
    let length = Math.min(DISTANCE_SENSOR_RANGE_CM, exitX, exitY);
    for (const obs of this.obstacles) {
      // Slab method
      const [nearX, farX] = slabInterval(x, dx, obs.x, obs.x + obs.width);
      const [nearY, farY] = slabInterval(y, dy, obs.y, obs.y + obs.height);
      const enter = Math.max(nearX, nearY, 0);
      if (enter <= Math.min(farX, farY) && enter < length) length = enter;
    }
    return length;
  }

  /** Floor color at (`x`, `y`) on the background image. */
  groundRgbAt(x: number, y: number): Rgb {
    return this.groundSampler?.(x, y, GROUND_SENSOR_RADIUS_CM) ?? WHITE;
  }
}
