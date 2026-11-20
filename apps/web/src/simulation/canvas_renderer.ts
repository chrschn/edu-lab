import type { ObstacleCorner, SimulationScene } from '@edulab/simulator';
import { chassisFills, chassisMatrixFills, obstacleCorners } from '@edulab/simulator';
import { getBackgroundImage } from './background_images.js';
import { getChassisImage } from './chassis_images.js';

/** Uniform scale and offset that fit the whole scene centered into a `width` × `height` box. */
interface SceneViewTransform {
  scale: number;
  offsetX: number;
  offsetY: number;
}

function sceneViewTransform(
  width: number,
  height: number,
  scene: SimulationScene,
): SceneViewTransform {
  const scale = Math.min(width / scene.width, height / scene.height);
  return {
    scale,
    offsetX: (width - scene.width * scale) / 2,
    offsetY: (height - scene.height * scale) / 2,
  };
}

/** Converts a pointer position (client coordinates) on `canvas` into scene coordinates. */
export function clientToScenePoint(
  canvas: HTMLCanvasElement,
  scene: SimulationScene,
  clientX: number,
  clientY: number,
): { x: number; y: number } {
  const rect = canvas.getBoundingClientRect();
  const { scale, offsetX, offsetY } = sceneViewTransform(
    canvas.clientWidth,
    canvas.clientHeight,
    scene,
  );
  // The bounding rect includes the border; client sizes do not.
  return {
    x: (clientX - rect.left - canvas.clientLeft - offsetX) / scale,
    y: (clientY - rect.top - canvas.clientTop - offsetY) / scale,
  };
}

/** Converts a length of `px` CSS pixels on `canvas` into scene cm. */
export function clientToSceneLength(
  canvas: HTMLCanvasElement,
  scene: SimulationScene,
  px: number,
): number {
  return px / sceneViewTransform(canvas.clientWidth, canvas.clientHeight, scene).scale;
}

/** Radius of the corner handles of the selected obstacle, in CSS px. */
export const OBSTACLE_HANDLE_RADIUS_PX = 5;
const HANDLE_LINE_WIDTH_PX = 2;
const HANDLE_STROKE = 'gray';
const HANDLE_FILL = 'black';
const HANDLE_ACTIVE_FILL = 'gray';

/** What the user has selected in the scene, which the renderer highlights. */
interface SceneSelection {
  obstacleId?: string;
  activeCorner?: ObstacleCorner;
}

/** Drop shadow under obstacles and robots, in cm (scaled to canvas px when applied). */
const DROP_SHADOW_COLOR = 'rgba(0, 0, 0, 0.5)';
const DROP_SHADOW_BLUR = 2;
const DROP_SHADOW_OFFSET = 1;

/** Width of obstacle outlines, in cm. */
const LINE_WIDTH = 0.8;

/** Width and color of the path robots draw with the pen down. */
const TRAIL_WIDTH = 2;
const TRAIL_COLOR = 'rgba(202, 33, 33, 0.5)';

/** Ultrasonic ray style: dash lengths in cm, wave speed in cm/s, widths in canvas px. */
const RAY_DASH = [6.7, 13.3];
const RAY_DASH_PERIOD = RAY_DASH[0] + RAY_DASH[1];
const RAY_WAVE_SPEED = 20;
const RAY_COLOR = '#555555';
const RAY_WIDTH_PX = 1;
const RAY_HIT_WIDTH_PX = 2;

/** Draws the ultrasonic rays as dashes moving outward over time, highlighting the nearest hit. */
function drawUltrasonicBeams(
  ctx: CanvasRenderingContext2D,
  scene: SimulationScene,
  scale: number,
  nowMs: number,
): void {
  ctx.save();
  ctx.lineCap = 'butt';
  for (const beam of scene.robots.flatMap((robot) => robot.ultrasonicBeams)) {
    const { origin } = beam;
    ctx.setLineDash(RAY_DASH);
    // A decreasing offset moves the dashes outward
    ctx.lineDashOffset = -(((nowMs / 1000) * RAY_WAVE_SPEED) % RAY_DASH_PERIOD);
    ctx.strokeStyle = RAY_COLOR;
    for (const end of beam.rayEnds) {
      const isNearest = end === beam.nearestHit;
      ctx.lineWidth = (isNearest ? RAY_HIT_WIDTH_PX : RAY_WIDTH_PX) / scale;
      ctx.beginPath();
      ctx.moveTo(origin.x, origin.y);
      ctx.lineTo(end.x, end.y);
      ctx.stroke();
    }
  }
  ctx.restore();
}

/** Makes the following fills and images of `ctx` cast a blurry drop shadow. */
function setDropShadow(ctx: CanvasRenderingContext2D, scale: number): void {
  ctx.shadowColor = DROP_SHADOW_COLOR;
  ctx.shadowBlur = DROP_SHADOW_BLUR * scale;
  ctx.shadowOffsetX = DROP_SHADOW_OFFSET * scale;
  ctx.shadowOffsetY = DROP_SHADOW_OFFSET * scale;
}

/** Draws the scene, fitted into the canvas, without changing it. */
export function drawSimulationSceneOnCanvas(
  ctx: CanvasRenderingContext2D,
  scene: SimulationScene,
  selection: SceneSelection = {},
  nowMs = performance.now(),
): void {
  const { width, height } = ctx.canvas;
  const { scale, offsetX, offsetY } = sceneViewTransform(width, height, scene);
  ctx.save();
  ctx.clearRect(0, 0, width, height);
  ctx.translate(offsetX, offsetY);
  ctx.scale(scale, scale);

  if (scene.background) {
    const image = getBackgroundImage(
      scene.background.file,
      scene.width * scale,
      scene.height * scale,
    );
    if (image) ctx.drawImage(image, 0, 0, scene.width, scene.height);
  }

  // Draw the robots' trails on the floor, as a single path so that crossings and overlapping
  // lines are not darker than the rest.
  ctx.save();
  ctx.beginPath();
  for (const robot of scene.robots) {
    for (const line of robot.trail) {
      line.forEach((pt, idx) => (idx === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
    }
  }
  ctx.strokeStyle = TRAIL_COLOR;
  ctx.lineWidth = TRAIL_WIDTH;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.restore();

  // Draw obstacles
  for (const obs of scene.obstacles) {
    ctx.save();
    setDropShadow(ctx, scale);
    ctx.fillStyle = obs.color;
    ctx.fillRect(obs.x, obs.y, obs.width, obs.height);
    ctx.restore();
    ctx.strokeStyle = '#1d252c';
    ctx.lineWidth = LINE_WIDTH;
    ctx.strokeRect(obs.x, obs.y, obs.width, obs.height);
  }

  // Under the robots, so rays start at the chassis edge
  drawUltrasonicBeams(ctx, scene, scale, nowMs);

  // Draw robots
  for (const robot of scene.robots) {
    ctx.save();
    ctx.translate(robot.pose.x, robot.pose.y);
    ctx.rotate(robot.pose.thetaRad);
    setDropShadow(ctx, scale);

    const display = robot.chassis.ids.display;
    const image = getChassisImage(
      robot.chassis.file,
      robot.hiddenSensorElementIds,
      chassisFills(robot, nowMs),
      display ? { elementId: display, fills: chassisMatrixFills(robot, nowMs) } : undefined,
    );
    if (image) {
      // The SVG faces up (−y), the robot's frame faces +x: turn by 90° and shift by the pivot.
      const { widthCm, lengthCm, pivotXCm, pivotYCm } = robot.chassisGeometry;
      ctx.rotate(Math.PI / 2);
      ctx.drawImage(image, -pivotXCm, -pivotYCm, widthCm, lengthCm);
    } else {
      // Until the image has loaded: the outline the robot collides with
      ctx.fillStyle = '#1d252c';
      ctx.beginPath();
      robot.footprint.forEach(({ x, y }, idx) => (idx === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
      ctx.closePath();
      ctx.fill();
    }

    ctx.restore();
  }

  // Corner handles of the selected obstacle, on top of everything so they can always be grabbed
  const selected = scene.obstacles.find((o) => o.id === selection.obstacleId);
  if (selected) {
    // Handles have a fixed size on screen, whatever the zoom and pixel density
    const cssPx = (ctx.canvas.clientWidth > 0 ? width / ctx.canvas.clientWidth : 1) / scale;
    ctx.lineWidth = HANDLE_LINE_WIDTH_PX * cssPx;
    ctx.strokeStyle = HANDLE_STROKE;
    obstacleCorners(selected).forEach((corner, i) => {
      ctx.fillStyle = i === selection.activeCorner ? HANDLE_ACTIVE_FILL : HANDLE_FILL;
      ctx.beginPath();
      ctx.arc(corner.x, corner.y, OBSTACLE_HANDLE_RADIUS_PX * cssPx, 0, 2 * Math.PI);
      ctx.stroke();
      ctx.fill();
    });
  }

  ctx.restore();
}
