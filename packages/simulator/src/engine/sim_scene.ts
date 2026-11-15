import type {
  ChassisSvgAsset,
  ConfigurationModel,
  RobotPluginManifest,
  StackMachineProgram,
  SvgAnchorContract,
} from '@edulab/protocol';
import { C } from '@edulab/protocol';
import type { ChassisGeometry, SimBackground } from '@edulab/platforms';
import { assignSensorElements, resolveChassis, unusedSensorElementIds } from '@edulab/platforms';
import type { InterpreterOptions, SimDriveTrain } from '../vm/interpreter.js';
import type { GroundRgbSampler, Rgb } from './ground_color.js';
import { lightPercent, paletteColor, senseColor, sensedColorValue } from './ground_color.js';
import {
  DEFAULT_DRIVE_TRAIN,
  setSensorValues,
  StackMachineInterpreter,
} from '../vm/interpreter.js';

/** Motor shaft speed per percent of motor power, about 1000°/s at full power like an EV3 motor. */
export const MOTOR_DEG_PER_SEC_PER_PERCENT = 10;

/** Start position of robots on a background, in cm from its top and left edge. */
const BACKGROUND_START_CM = 50;

/** Radius of the floor spot a color or line sensor sees, in cm. */
const GROUND_SENSOR_RADIUS_CM = 1;

/** Reflected light in percent below which a line sensor sees a line. */
const LINE_LIGHT_THRESHOLD = 50;

const WHITE: Rgb = [255, 255, 255];

/** The values of the colour blocks of a robot, i.e. its colour picker presets. */
function colourPalette(manifest: RobotPluginManifest): string[] {
  return manifest.programmingBlocks.flatMap((p) => {
    const hex = p.blockType === 'robColour_picker' ? p.defaultFields?.COLOUR : undefined;
    return typeof hex === 'string' ? [hex] : [];
  });
}

interface Point {
  x: number;
  y: number;
}

/** Convex outline of a robot in cm around its pivot (x forward, y to the right). */
export type SimRobotFootprint = readonly Point[];

/** Footprint of a chassis: its measured outline at scene scale. */
export function chassisFootprint(geometry: ChassisGeometry): SimRobotFootprint {
  return geometry.outline.map(([forward, right]) => ({
    x: forward,
    y: right,
  }));
}

/** Scene points of a footprint at `pose`. */
function placeFootprint(footprint: SimRobotFootprint, pose: SimRobotPose): Point[] {
  const cosT = Math.cos(pose.thetaRad);
  const sinT = Math.sin(pose.thetaRad);
  return footprint.map(({ x, y }) => ({
    x: pose.x + x * cosT - y * sinT,
    y: pose.y + x * sinT + y * cosT,
  }));
}

/** Whether the projections of two convex polygons onto the axis (`ax`, `ay`) are disjoint. */
function separatedAlong(a: readonly Point[], b: readonly Point[], ax: number, ay: number): boolean {
  const project = (points: readonly Point[]) => points.map((p) => p.x * ax + p.y * ay);
  const pa = project(a);
  const pb = project(b);
  return Math.max(...pa) <= Math.min(...pb) || Math.max(...pb) <= Math.min(...pa);
}

/** Whether two convex polygons are disjoint (separating axis theorem). */
function convexPolygonsDisjoint(a: readonly Point[], b: readonly Point[]): boolean {
  return [a, b].some((polygon) =>
    polygon.some((p, i) => {
      const q = polygon[(i + 1) % polygon.length];
      return separatedAlong(a, b, q.y - p.y, p.x - q.x);
    }),
  );
}

/** Corners of an axis-aligned rectangle. */
function rectCorners(rect: { x: number; y: number; width: number; height: number }): Point[] {
  return [
    { x: rect.x, y: rect.y },
    { x: rect.x + rect.width, y: rect.y },
    { x: rect.x + rect.width, y: rect.y + rect.height },
    { x: rect.x, y: rect.y + rect.height },
  ];
}

/** Whether `point` lies inside the convex polygon. */
function insideConvexPolygon(point: Point, polygon: readonly Point[]): boolean {
  let sign = 0;
  for (let i = 0; i < polygon.length; i++) {
    const p = polygon[i];
    const q = polygon[(i + 1) % polygon.length];
    const cross = Math.sign((q.x - p.x) * (point.y - p.y) - (q.y - p.y) * (point.x - p.x));
    if (cross !== 0 && sign !== 0 && cross !== sign) return false;
    if (cross !== 0) sign = cross;
  }
  return true;
}

/** Ray distances at which a ray enters and leaves the slab `min..max` along one axis. */
function slabInterval(start: number, dir: number, min: number, max: number): [number, number] {
  if (dir === 0)
    return start >= min && start <= max ? [-Infinity, Infinity] : [Infinity, -Infinity];
  const a = (min - start) / dir;
  const b = (max - start) / dir;
  return a < b ? [a, b] : [b, a];
}

/** Motor shaft speed in °/s; power is limited to ±100 %. */
function motorDegPerSec(powerPercent: number): number {
  return Math.max(-100, Math.min(100, powerPercent)) * MOTOR_DEG_PER_SEC_PER_PERCENT;
}

/** Drive train of the configuration: its left and right drive motors and wheel dimensions. */
export function resolveDriveTrain(
  config: ConfigurationModel,
  preset?: ConfigurationModel,
): SimDriveTrain {
  // Dimensions missing in the configuration come from the preset, then from the defaults.
  const driveTrain: SimDriveTrain = {
    ...DEFAULT_DRIVE_TRAIN,
    wheelDiameterCm:
      config.wheelDiameterCm ?? preset?.wheelDiameterCm ?? DEFAULT_DRIVE_TRAIN.wheelDiameterCm,
    trackWidthCm: config.trackWidthCm ?? preset?.trackWidthCm ?? DEFAULT_DRIVE_TRAIN.trackWidthCm,
  };
  for (const comp of Object.values(config.components)) {
    const side = String(comp.properties.MOTOR_DRIVE ?? '').toUpperCase();
    const port = (comp.connections.PORT || comp.name).toLowerCase();
    if (side === 'LEFT') driveTrain.leftPort = port;
    else if (side === 'RIGHT') driveTrain.rightPort = port;
  }
  return driveTrain;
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
  localOffsetX: number;
  localOffsetY: number;
  localAngleRad: number;
  outline?: SimRobotFootprint;
}

/** Range of distance sensors in cm. */
export const DISTANCE_SENSOR_RANGE_CM = 250;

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
  trail: Array<Array<{ x: number; y: number }>>;
}

/** Component types of buttons, which the program reads as `keys` sensor. */
const KEY_COMPONENT_TYPES = ['KEYS', 'KEY', 'BUTTON'];

function interpreterOptions(manifest: RobotPluginManifest): InterpreterOptions {
  return { matrixDisplay: !!manifest.robotView?.matrix };
}

const TRAIL_POINT_SPACING_CM = 0.5;

/** Whether `robot` moves on wheels: stationary boards only do so mounted on a Calli:bot. */
export function robotDrives(robot: SimRobotInstance): boolean {
  return robot.manifest.kinematics !== 'stationary' || !!robot.configuration.components.CALLIBOT;
}

/** Fill of a pressed touch sensor. */
const PRESSED_TOUCH_FILL = '#ff0000';

/** Fill of a color sensor that detects no color of the robot's colour palette: 50% grey. */
const UNKNOWN_COLOR_FILL = '#808080';

/** When a flashing LED is lit, as intervals of its 1s cycle. */
const LED_BLINK_LIT_INTERVALS: Readonly<Record<string, ReadonlyArray<readonly [number, number]>>> =
  {
    flash: [[0.5, 1]],
    reset: [[0.5, 1]],
    double_flash: [
      [0.5, 0.67],
      [0.83, 1],
    ],
  };

/** Whether an LED in `mode` is lit at the time `nowMs`. */
export function ledLit(mode: string, nowMs: number): boolean {
  if (mode === 'off') return false;
  const intervals = LED_BLINK_LIT_INTERVALS[mode];
  if (!intervals) return true;
  const phase = (nowMs / 1000) % 1;
  return intervals.some(([from, to]) => phase >= from && phase < to);
}

/** Fills of the chassis SVG elements by ID, showing the sensor readings and lit LEDs at `nowMs`. */
export function chassisFills(robot: SimRobotInstance, nowMs = 0): Record<string, string> {
  const fills = { ...robot.sensorFills };
  // Without a fill, LEDs keep the look of the SVG once the program has ended.
  if (robot.interpreter.isTerminated()) return fills;
  const leds = robot.interpreter.hardwareState.actions.leds;
  for (const [port, elementId] of Object.entries(robot.chassis.ids.leds)) {
    const led = leds[port];
    if (led && ledLit(led.mode, nowMs)) fills[elementId] = led.color;
  }
  return fills;
}

/** Gap in cm up to which a touch sensor counts as touching an obstacle or wall. */
const CONTACT_TOLERANCE_CM = 0.2;

/** Halvings when searching how far a blocked move can go, which brings it within contact. */
const CONTACT_SEARCH_STEPS = 16;

/** The configured sensors' SVG elements with their measured placement, and the unused ones. */
export function resolveActiveSvgSensors(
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

  /** Where robots start unless a pose is given. */
  defaultRobotPose(): SimRobotPose {
    return this.background
      ? { x: BACKGROUND_START_CM, y: BACKGROUND_START_CM, thetaRad: 0 }
      : { x: 56, y: 100, thetaRad: 0 };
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
    const pose = params.initialPose ?? this.defaultRobotPose();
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
        interpreterOptions(params.manifest),
      ),
      pressedKeys: new Set(),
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
        interpreterOptions(robot.manifest),
      );
      robot.odometryOrigin = { ...robot.pose };
      this.updateKeySensors(robot);
    }
  }

  /** Presses or releases the button `port` of `robot`. */
  setKeyPressed(robot: SimRobotInstance, port: string, pressed: boolean): void {
    if (pressed) robot.pressedKeys.add(port);
    else robot.pressedKeys.delete(port);
    this.updateKeySensors(robot);
  }

  /** Writes the state of the configured and of the pressed buttons of `robot`. */
  private updateKeySensors(robot: SimRobotInstance): void {
    const ports = new Set(robot.pressedKeys);
    for (const comp of Object.values(robot.configuration.components)) {
      if (KEY_COMPONENT_TYPES.includes(comp.componentType.toUpperCase())) ports.add(comp.name);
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
      this.updateRobotSensors(robot);
      robot.interpreter.stepFrame(nowMs);
      this.moveRobot(robot, this.turnMotors(robot, dtSeconds));
    }
  }

  /** Turns every motor by its power for `dtSeconds`; returns their rotations in degrees. */
  private turnMotors(robot: SimRobotInstance, dtSeconds: number): Record<string, number> {
    const rotations: Record<string, number> = {};
    for (const [port, motor] of Object.entries(robot.interpreter.hardwareState.motors)) {
      let degrees = motorDegPerSec(motor.power) * dtSeconds;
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

  /** Moves the robot by the rotation of its wheel motors. */
  private moveRobot(robot: SimRobotInstance, rotations: Record<string, number>): void {
    if (!robotDrives(robot)) return;
    const { leftPort, rightPort, wheelDiameterCm, trackWidthCm } = robot.driveTrain;
    const wheelCm = (port: string) => ((rotations[port] ?? 0) / 360) * Math.PI * wheelDiameterCm;
    const leftCm = wheelCm(leftPort);
    const rightCm = wheelCm(rightPort);
    if (leftCm === 0 && rightCm === 0) return;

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
        return;
      }
      next = poseAt(free);
    }

    robot.pose.x = next.x;
    robot.pose.y = next.y;
    robot.pose.thetaRad = next.thetaRad;
    this.extendTrail(robot);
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

  updateRobotSensors(robot: SimRobotInstance): void {
    const state = robot.interpreter.hardwareState;
    const cosT = Math.cos(robot.pose.thetaRad);
    const sinT = Math.sin(robot.pose.thetaRad);
    robot.ultrasonicBeams = [];
    robot.sensorFills = {};

    this.updateKeySensors(robot);

    // Always update Gyro/Compass
    const deg = ((((robot.pose.thetaRad * 180) / Math.PI) % 360) + 360) % 360;
    setSensorValues(state, 'NO_PORT', 'gyro', { angle: Math.round(deg), rate: 0 });
    setSensorValues(state, 'NO_PORT', 'compass', { angle: Math.round(deg) });

    // Odometry in cm and degrees since the start of the program, in canvas orientation.
    const origin = robot.odometryOrigin;
    setSensorValues(state, 'NO_PORT', 'odometry', {
      x: robot.pose.x - origin.x,
      y: robot.pose.y - origin.y,
      theta: ((robot.pose.thetaRad - origin.thetaRad) * 180) / Math.PI,
    });

    // Encoders of the configured motors, under the port names the program uses.
    for (const comp of Object.values(robot.configuration.components)) {
      if (comp.componentType.toUpperCase() !== 'MOTOR') continue;
      const port = comp.connections.PORT || comp.name;
      const degree = state.motors[port.toLowerCase()]?.angle ?? 0;
      setSensorValues(state, port, 'encoder', {
        degree,
        rotations: degree / 360,
        distance: (degree / 360) * Math.PI * robot.driveTrain.wheelDiameterCm,
      });
    }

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
      } else if (mount.componentType === 'COLOR' || mount.componentType === 'INFRARED') {
        const rgb = this.groundRgbAt(worldX, worldY);
        const sensed = senseColor(rgb);
        const colour = sensedColorValue(sensed, robot.colourPalette);
        if (mount.componentType === 'COLOR') {
          const fill = sensed === 'NONE' ? undefined : paletteColor(sensed, robot.colourPalette);
          robot.sensorFills[mount.svgElementId] = fill ?? UNKNOWN_COLOR_FILL;
        }
        const light = Math.round(lightPercent(rgb));
        setSensorValues(state, mount.port, 'color', {
          color: colour,
          colour,
          light,
          rgb: rgb.map(Math.round),
          ambientlight: 0,
        });
        setSensorValues(state, mount.port, 'infrared', {
          distance: this.raycastDistanceCm(worldX, worldY, worldAngle),
          line: light < LINE_LIGHT_THRESHOLD ? 1 : 0,
          light,
        });
      } else if (mount.componentType === 'TOUCH') {
        const pressed =
          mount.outline !== undefined &&
          this.touchesObstacleOrWall(placeFootprint(mount.outline, robot.pose));
        setSensorValues(state, mount.port, 'touch', { pressed });
        if (pressed) robot.sensorFills[mount.svgElementId] = PRESSED_TOUCH_FILL;
      }
    }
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
