import * as fs from 'node:fs';
import * as path from 'node:path';
import type {
  ChassisSvgAsset,
  ConfigurationModel,
  RobotViewMatrix,
  SvgAnchorContract,
} from '@edulab/protocol';
import type { Element } from '@xmldom/xmldom';
import { DOMParser, onErrorStopParsing } from '@xmldom/xmldom';
import SvgPath from 'svgpath';
import type { ChassisGeometry, SensorPlacement } from '../src/chassis_geometry.js';
import { FALLBACK_CHASSIS } from '../src/chassis_geometry.js';
import {
  ALL_ROBOT_PLATFORMS,
  matrixLedOrder,
  SENSOR_INDICATOR_SUFFIX,
  unusedSensorElementIds,
} from '../src/index.js';

/** Path of the generated module holding the geometry of all robot chassis. */
export const GENERATED_GEOMETRY_PATH = path.resolve(
  path.dirname(new URL(import.meta.url).pathname),
  '../src/chassis_geometry.generated.ts',
);

/** Segments per Bézier curve when flattening paths. */
const CURVE_SEGMENTS = 16;

/** Largest deviation in cm allowed when simplifying a chassis outline. */
const OUTLINE_TOLERANCE_CM = 0.05;

/** Sensor types whose candidate elements must state the direction they face by a rotation. */
const ORIENTED_SENSOR_TYPES = new Set(['ULTRASONIC']);

/** Sensor types that sense by touching, whose drawn shape is measured as their outline. */
const CONTACT_SENSOR_TYPES = new Set(['TOUCH']);

/** Elements whose content is not drawn where it is defined. */
const NON_RENDERED_TAGS = new Set([
  'defs',
  'clipPath',
  'mask',
  'marker',
  'pattern',
  'symbol',
  'metadata',
]);

interface Point {
  x: number;
  y: number;
}

/** Parses SVG source and returns its root `<svg>` element. */
export function parseSvg(svgContent: string): Element {
  const doc = new DOMParser({ onError: onErrorStopParsing }).parseFromString(
    svgContent,
    'image/svg+xml',
  );
  const root = doc.documentElement;
  if (!root || root.localName !== 'svg') throw new Error('has no <svg> root element');
  return root;
}

export function childElements(element: Element): Element[] {
  return Array.from(element.childNodes).filter((n): n is Element => n.nodeType === n.ELEMENT_NODE);
}

/** All `id` attributes of the elements in the tree. */
export function collectSvgIds(root: Element): Set<string> {
  const ids = new Set<string>();
  const visit = (element: Element) => {
    const id = element.getAttribute('id');
    if (id) ids.add(id);
    childElements(element).forEach(visit);
  };
  visit(root);
  return ids;
}

export function findById(element: Element, id: string): Element | undefined {
  if (element.getAttribute('id') === id) return element;
  for (const child of childElements(element)) {
    const found = findById(child, id);
    if (found) return found;
  }
  return undefined;
}

/** The `transform`s of `element` and its ancestors, outermost first, as one transform list. */
function transformChain(element: Element): string {
  const transforms: string[] = [];
  for (let e: Element | null = element; e; e = e.parentNode as Element | null) {
    if (e.nodeType !== e.ELEMENT_NODE) break;
    const transform = e.getAttribute('transform');
    if (transform) transforms.unshift(transform);
  }
  return transforms.join(' ');
}

/** Path data equivalent to a basic shape or path element, or `undefined` for other elements. */
function shapePathData(element: Element): string | undefined {
  const num = (name: string) => Number(element.getAttribute(name) ?? 0) || 0;
  switch (element.localName) {
    case 'path':
      return element.getAttribute('d') ?? undefined;
    case 'rect': {
      const [x, y, w, h] = [num('x'), num('y'), num('width'), num('height')];
      const rxAttr = element.getAttribute('rx');
      const ryAttr = element.getAttribute('ry');
      const rx = Math.min(Number(rxAttr ?? ryAttr ?? 0) || 0, w / 2);
      const ry = Math.min(Number(ryAttr ?? rxAttr ?? 0) || 0, h / 2);
      if (rx === 0 || ry === 0) return `M${x} ${y}H${x + w}V${y + h}H${x}Z`;
      const arc = (ex: number, ey: number) => `A${rx} ${ry} 0 0 1 ${ex} ${ey}`;
      return (
        `M${x + rx} ${y}H${x + w - rx}${arc(x + w, y + ry)}V${y + h - ry}${arc(x + w - rx, y + h)}` +
        `H${x + rx}${arc(x, y + h - ry)}V${y + ry}${arc(x + rx, y)}Z`
      );
    }
    case 'circle':
    case 'ellipse': {
      const [cx, cy] = [num('cx'), num('cy')];
      const rx = element.localName === 'circle' ? num('r') : num('rx');
      const ry = element.localName === 'circle' ? num('r') : num('ry');
      return `M${cx - rx} ${cy}A${rx} ${ry} 0 1 0 ${cx + rx} ${cy}A${rx} ${ry} 0 1 0 ${cx - rx} ${cy}Z`;
    }
    case 'line':
      return `M${num('x1')} ${num('y1')}L${num('x2')} ${num('y2')}`;
    case 'polyline':
    case 'polygon': {
      const coords = (element.getAttribute('points') ?? '')
        .trim()
        .split(/[\s,]+/)
        .map(Number);
      const pairs: string[] = [];
      for (let i = 0; i + 1 < coords.length; i += 2) pairs.push(`${coords[i]} ${coords[i + 1]}`);
      return pairs.length > 0 ? `M${pairs.join('L')}` : undefined;
    }
    default:
      return undefined;
  }
}

/** Points along path data `d` in root coordinates, with curves flattened into line segments. */
function flattenPath(d: string, transform: string): Point[] {
  const points: Point[] = [];
  const bezier = (p: number[], t: number) => {
    // De Casteljau on the flat coordinate list [x0, y0, x1, y1, ...]
    const q = [...p];
    for (let n = q.length / 2 - 1; n > 0; n--) {
      for (let i = 0; i < n; i++) {
        q[2 * i] = q[2 * i] + (q[2 * i + 2] - q[2 * i]) * t;
        q[2 * i + 1] = q[2 * i + 1] + (q[2 * i + 3] - q[2 * i + 1]) * t;
      }
    }
    return { x: q[0], y: q[1] };
  };
  new SvgPath(d)
    .transform(transform)
    .abs()
    .unarc()
    .unshort()
    .iterate((segment: [string, ...number[]], _index: number, x: number, y: number) => {
      const [command, ...args] = segment;
      switch (command) {
        case 'M':
        case 'L':
          points.push({ x: args[0], y: args[1] });
          break;
        case 'H':
          points.push({ x: args[0], y });
          break;
        case 'V':
          points.push({ x, y: args[0] });
          break;
        case 'C':
        case 'Q':
          for (let i = 1; i <= CURVE_SEGMENTS; i++)
            points.push(bezier([x, y, ...args], i / CURVE_SEGMENTS));
          break;
      }
    });
  return points;
}

/** Points of all shapes in the subtree of `element`, skipping the subtrees with an ID in `skipIds`. */
function shapePoints(element: Element, skipIds: ReadonlySet<string> = new Set()): Point[] {
  const id = element.getAttribute('id');
  if ((id && skipIds.has(id)) || NON_RENDERED_TAGS.has(element.localName ?? '')) return [];
  if (element.getAttribute('display') === 'none') return [];
  const d = shapePathData(element);
  const own = d ? flattenPath(d, transformChain(element)) : [];
  return [...own, ...childElements(element).flatMap((child) => shapePoints(child, skipIds))];
}

function boundingBoxCenter(points: Point[]): Point {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
}

/** Convex hull of `points` (Andrew's monotone chain). */
function convexHull(points: Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (sorted.length < 3) return sorted;
  const cross = (o: Point, a: Point, b: Point) =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const half = (input: Point[]) => {
    const chain: Point[] = [];
    for (const p of input) {
      while (chain.length >= 2 && cross(chain[chain.length - 2], chain[chain.length - 1], p) <= 0)
        chain.pop();
      chain.push(p);
    }
    chain.pop();
    return chain;
  };
  return [...half(sorted), ...half([...sorted].reverse())];
}

/** Clips a convex polygon to an axis-aligned rectangle (Sutherland–Hodgman). */
function clipToRect(
  polygon: Point[],
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
): Point[] {
  const clip = (
    points: Point[],
    inside: (p: Point) => boolean,
    cut: (a: Point, b: Point) => Point,
  ) =>
    points.flatMap((p, i) => {
      const prev = points[(i + points.length - 1) % points.length];
      if (inside(p)) return inside(prev) ? [p] : [cut(prev, p), p];
      return inside(prev) ? [cut(prev, p)] : [];
    });
  const atX = (x: number) => (a: Point, b: Point) => ({
    x,
    y: a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x),
  });
  const atY = (y: number) => (a: Point, b: Point) => ({
    x: a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y),
    y,
  });
  let result = clip(polygon, (p) => p.x >= minX, atX(minX));
  result = clip(result, (p) => p.x <= maxX, atX(maxX));
  result = clip(result, (p) => p.y >= minY, atY(minY));
  return clip(result, (p) => p.y <= maxY, atY(maxY));
}

/** Drops polygon points closer than `tolerance` to the line through their neighbors. */
function simplifyPolygon(points: Point[], tolerance: number): Point[] {
  const result = [...points];
  let removed = true;
  while (removed && result.length > 3) {
    removed = false;
    for (let i = 0; i < result.length && result.length > 3; i++) {
      const prev = result[(i + result.length - 1) % result.length];
      const next = result[(i + 1) % result.length];
      const p = result[i];
      const length = Math.hypot(next.x - prev.x, next.y - prev.y);
      const distance =
        Math.abs((next.x - prev.x) * (prev.y - p.y) - (prev.x - p.x) * (next.y - prev.y)) / length;
      if (length === 0 || distance < tolerance) {
        result.splice(i, 1);
        removed = true;
      }
    }
  }
  return result;
}

const round = (value: number, digits = 4) => {
  const f = 10 ** digits;
  return Math.round(value * f) / f + 0;
};

/** Measures the size, pivot, outline, and sensor placements of a chassis SVG, ignoring strokes. */
export function measureChassisSvg(
  svgContent: string,
  ids: SvgAnchorContract,
  hiddenIds: readonly string[] = [],
  matrix?: Pick<RobotViewMatrix, 'rows' | 'columns'>,
): ChassisGeometry {
  // Each violated convention throws an error describing it.
  const root = parseSvg(svgContent);
  const viewBox = root
    .getAttribute('viewBox')
    ?.trim()
    .split(/[\s,]+/)
    .map(Number);
  if (!viewBox || viewBox.length !== 4 || viewBox.some(Number.isNaN)) {
    throw new Error('has no valid viewBox');
  }
  const [vbX, vbY, vbWidth, vbHeight] = viewBox as [number, number, number, number];
  const cm = (value: string | null) =>
    value && /^\d+(\.\d+)?cm$/.test(value) ? Number(value.slice(0, -2)) : undefined;
  const widthCm = cm(root.getAttribute('width'));
  const lengthCm = cm(root.getAttribute('height'));
  if (!widthCm || !lengthCm) {
    throw new Error('must state its real width and height in cm (e.g. width="15cm")');
  }
  const cmPerUnit = widthCm / vbWidth;
  if (Math.abs(lengthCm / vbHeight - cmPerUnit) > 1e-3 * cmPerUnit) {
    throw new Error('has a width/height in cm that does not match the aspect ratio of its viewBox');
  }

  const elementShapePoints = (id: string, skipIds?: ReadonlySet<string>) => {
    const element = findById(root, id);
    if (!element) throw new Error(`has no element id="${id}"`);
    const points = shapePoints(element, skipIds);
    if (points.length === 0) throw new Error(`has no shapes in element id="${id}"`);
    return points;
  };

  // The midpoint between the wheel centers, or the `viewBox` center without wheels.
  let pivot: Point = { x: vbX + vbWidth / 2, y: vbY + vbHeight / 2 };
  if (ids.wheelLeft && ids.wheelRight) {
    const left = boundingBoxCenter(elementShapePoints(ids.wheelLeft));
    const right = boundingBoxCenter(elementShapePoints(ids.wheelRight));
    pivot = { x: (left.x + right.x) / 2, y: (left.y + right.y) / 2 };
  }

  // Only what lies inside the viewBox is drawn. SVG front is −y, so forward = −Δy and right = +Δx.
  const hull = clipToRect(
    convexHull(elementShapePoints(ids.chassis, new Set(hiddenIds))),
    vbX,
    vbY,
    vbX + vbWidth,
    vbY + vbHeight,
  );
  const toRobotFrame = (p: Point): Point => ({
    x: (pivot.y - p.y) * cmPerUnit,
    y: (p.x - pivot.x) * cmPerUnit,
  });

  // Candidates missing from the file are left out here; `validate:svg` reports them.
  const sensors: Record<string, SensorPlacement> = {};
  for (const [componentType, mount] of Object.entries(ids.sensorMounts)) {
    for (const id of mount.candidates) {
      const element = findById(root, id);
      if (!element || sensors[id]) continue;
      const transform = transformChain(element);
      const points = shapePoints(element);
      // The indicator inside a candidate, which shows the readings, is where it senses; otherwise
      // the whole candidate, and one without shapes, such as an empty `transform`, marks its origin.
      const indicatorId = `${id}${SENSOR_INDICATOR_SUFFIX}`;
      const indicator = findById(element, indicatorId);
      if (!indicator && findById(root, indicatorId)) {
        throw new Error(`has element id="${indicatorId}" outside its sensor element id="${id}"`);
      }
      const spotPoints = shapePoints(indicator ?? element);
      const position = toRobotFrame(
        spotPoints.length > 0 ? boundingBoxCenter(spotPoints) : flattenPath('M0 0', transform)[0],
      );
      const placement: SensorPlacement = {
        forward: round(position.x, 2),
        right: round(position.y, 2),
        ...(indicator ? { indicatorId } : {}),
      };
      if (ORIENTED_SENSOR_TYPES.has(componentType)) {
        if (!/\b(rotate|matrix)\s*\(/.test(transform)) {
          throw new Error(
            `has no rotate() or matrix() transform on sensor element id="${id}" or its ` +
              'ancestors, which states the direction it faces (use rotate(0) for straight ahead)',
          );
        }
        // The direction the element's "up" (front) points to after its transforms; rounding the
        // sideways part keeps a heading of exactly backwards at +π.
        const [origin, up] = flattenPath('M0 0L0 -1', transform);
        placement.headingRad = round(Math.atan2(round(up.x - origin.x, 9), origin.y - up.y));
      }
      if (CONTACT_SENSOR_TYPES.has(componentType)) {
        if (points.length === 0) throw new Error(`has no shapes in sensor element id="${id}"`);
        placement.outline = simplifyPolygon(
          convexHull(points).map(toRobotFrame),
          OUTLINE_TOLERANCE_CM,
        ).map((p) => [round(p.x, 2), round(p.y, 2)] as const);
      }
      sensors[id] = placement;
    }
  }

  // A display group of LEDs shows the robot's LED matrix; a plain shape shows nothing.
  const display = matrix && ids.display ? findById(root, ids.display) : undefined;
  const leds = display ? childElements(display) : [];
  const matrixCells =
    matrix && leds.length > 0
      ? matrixLedOrder(
          leds.map((led) => ({ ...boundingBoxCenter(shapePoints(led)), width: 0, height: 0 })),
          matrix.rows,
          matrix.columns,
        )
      : undefined;

  return {
    widthCm: round(widthCm),
    lengthCm: round(lengthCm),
    pivotXCm: round((pivot.x - vbX) * cmPerUnit),
    pivotYCm: round((pivot.y - vbY) * cmPerUnit),
    outline: simplifyPolygon(hull.map(toRobotFrame), OUTLINE_TOLERANCE_CM).map(
      (p) => [round(p.x, 2), round(p.y, 2)] as const,
    ),
    sensors,
    ...(matrixCells ? { matrixCells } : {}),
  };
}

/** Every chassis SVG referenced by a platform or one of its presets, labeled by its referrer. */
export function referencedChassisAssets(): Array<{ owner: string; asset: ChassisSvgAsset }> {
  const assets: Array<{ owner: string; asset: ChassisSvgAsset }> = [];
  for (const manifest of ALL_ROBOT_PLATFORMS) {
    if (manifest.chassis) assets.push({ owner: manifest.id, asset: manifest.chassis });
    for (const preset of manifest.presetConfigurations) {
      if (preset.chassis)
        assets.push({ owner: `${manifest.id}/${preset.id}`, asset: preset.chassis });
    }
  }
  return assets;
}

/** The chassis to measure, keyed like `chassisGeometryKey`: per robot and per preset with its own. */
function chassisGeometrySources(): Array<{
  key: string;
  asset: ChassisSvgAsset;
  configuration: ConfigurationModel;
  matrix?: RobotViewMatrix;
}> {
  return ALL_ROBOT_PLATFORMS.flatMap((manifest) => {
    const defaultPreset =
      manifest.presetConfigurations.find((p) => p.isDefault) ?? manifest.presetConfigurations[0];
    return [
      {
        key: manifest.id,
        asset: manifest.chassis ?? FALLBACK_CHASSIS,
        configuration: defaultPreset.configuration,
        matrix: manifest.robotView?.matrix,
      },
      ...manifest.presetConfigurations.flatMap((preset) =>
        preset.chassis
          ? [
              {
                key: `${manifest.id}/${preset.id}`,
                asset: preset.chassis,
                configuration: preset.configuration,
                matrix: manifest.robotView?.matrix,
              },
            ]
          : [],
      ),
    ];
  });
}

/** Renders the generated geometry module, with the errors of chassis that could not be measured. */
export function renderChassisGeometryModule(chassisDir: string): {
  source: string;
  errors: string[];
} {
  const lines: string[] = [];
  const errors: string[] = [];
  const sources = chassisGeometrySources().sort((a, b) => a.key.localeCompare(b.key, 'en'));
  for (const { key, asset, configuration, matrix } of sources) {
    const fullPath = path.join(chassisDir, asset.file);
    if (!fs.existsSync(fullPath)) continue;
    try {
      const svg = fs.readFileSync(fullPath, 'utf8');
      const hiddenIds = unusedSensorElementIds(configuration, asset.ids);
      const g = measureChassisSvg(svg, asset.ids, hiddenIds, matrix);
      lines.push(
        `  '${key}': {`,
        `    widthCm: ${g.widthCm}, lengthCm: ${g.lengthCm}, pivotXCm: ${g.pivotXCm}, pivotYCm: ${g.pivotYCm},`,
        `    outline: [${g.outline.map(([x, y]) => `[${x}, ${y}]`).join(', ')}],`,
        '    sensors: {',
        ...Object.entries(g.sensors).map(
          ([id, { forward, right, headingRad, outline, indicatorId }]) =>
            `      '${id}': { forward: ${forward}, right: ${right}` +
            (headingRad === undefined ? '' : `, headingRad: ${headingRad}`) +
            (indicatorId === undefined ? '' : `, indicatorId: '${indicatorId}'`) +
            (outline === undefined
              ? ''
              : `, outline: [${outline.map(([x, y]) => `[${x}, ${y}]`).join(', ')}]`) +
            ' },',
        ),
        '    },',
        ...(g.matrixCells
          ? [`    matrixCells: [${g.matrixCells.map((row) => `[${row.join(', ')}]`).join(', ')}],`]
          : []),
        '  },',
      );
    } catch (e) {
      errors.push(`${key}: SVG asset "${asset.file}" ${(e as Error).message}`);
    }
  }

  const source = [
    '// Generated by `pnpm run generate:svg` from the chassis SVGs in `assets/robot_chassis/`. Do not edit.',
    "import type { ChassisGeometry } from './chassis_geometry.js';",
    '',
    'export const CHASSIS_GEOMETRY: Record<string, ChassisGeometry> = {',
    ...lines,
    '};',
    '',
  ].join('\n');
  return { source, errors };
}
