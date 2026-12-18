import * as fs from 'node:fs';
import * as path from 'node:path';
import type { SvgAnchorContract } from '@edulab/protocol';
import type { Element } from '@xmldom/xmldom';
import type { RobotView } from '@edulab/protocol';
import { ALL_ROBOT_PLATFORMS, SIM_BACKGROUNDS } from '../src/index.js';
import {
  childElements,
  collectSvgIds,
  findById,
  GENERATED_GEOMETRY_PATH,
  parseSvg,
  referencedChassisAssets,
  renderChassisGeometryModule,
} from './svg_geometry.js';

const DISALLOWED_SVG_TAGS: ReadonlySet<string> = new Set([
  'script',
  'foreignobject',
  'iframe',
  'object',
  'embed',
]);

/** Checks that a bundled SVG contains no scripts, event handlers, or external URL references. */
export function validateSvgSecurity(owner: string, root: Element): string[] {
  const errors: string[] = [];
  const stack: Element[] = [root];
  while (stack.length > 0) {
    const el = stack.pop();
    if (!el) break;
    const tag = (el.localName || el.tagName || '').toLowerCase();
    if (DISALLOWED_SVG_TAGS.has(tag)) {
      errors.push(`${owner}: disallowed <${tag}> element`);
    }
    const attrs = el.attributes;
    for (let i = 0; i < attrs.length; i++) {
      const attr = attrs.item(i);
      if (!attr) continue;
      const name = (attr.localName || attr.name).toLowerCase();
      const value = attr.value.trim();
      if (name.startsWith('on')) {
        errors.push(`${owner}: disallowed event handler attribute "${attr.name}"`);
      } else if (name === 'href' && !value.startsWith('#')) {
        errors.push(`${owner}: disallowed external or non-fragment ${attr.name}="${value}"`);
      } else if (name === 'style') {
        if (/@import\b/i.test(value) || /url\(\s*(['"]?)(?!#)/i.test(value)) {
          errors.push(`${owner}: disallowed external CSS reference in style attribute`);
        }
      } else if (/^(?:javascript|vbscript|data:text\/html):/i.test(value)) {
        errors.push(`${owner}: disallowed URI scheme in attribute "${attr.name}"`);
      }
    }
    if (tag === 'style') {
      const css = el.textContent ?? '';
      if (/@import\b/i.test(css) || /url\(\s*(['"]?)(?!#)/i.test(css)) {
        errors.push(`${owner}: disallowed external CSS reference in <style>`);
      }
    }
    for (const child of childElements(el)) stack.push(child);
  }
  return errors;
}

function collectRequiredIds(contract: SvgAnchorContract): string[] {
  const required = new Set<string>();
  required.add(contract.chassis);
  if (contract.wheelLeft) required.add(contract.wheelLeft);
  if (contract.wheelRight) required.add(contract.wheelRight);
  if (contract.wheelFrontLeft) required.add(contract.wheelFrontLeft);
  if (contract.wheelFrontRight) required.add(contract.wheelFrontRight);
  if (contract.wheelRearLeft) required.add(contract.wheelRearLeft);
  if (contract.wheelRearRight) required.add(contract.wheelRearRight);
  if (contract.display) required.add(contract.display);

  for (const id of Object.values(contract.leds)) {
    required.add(id);
  }
  for (const id of Object.values(contract.pins)) {
    required.add(id);
  }
  for (const mount of Object.values(contract.sensorMounts)) {
    for (const c of mount.candidates) {
      required.add(c);
    }
    for (const list of Object.values(mount.cardinalityMap)) {
      for (const c of list) {
        required.add(c);
      }
    }
  }
  return Array.from(required);
}

/** Splits a generated geometry module into its header, its chassis entries (sorted) and its end. */
function geometryModuleParts(source: string): string[] {
  const parts: string[] = [''];
  for (const line of source.split('\n')) {
    // Each chassis entry starts with its quoted key at two spaces of indentation
    if (line.startsWith("  '") || line === '};') parts.push('');
    parts[parts.length - 1] += `${line}\n`;
  }
  const header = parts.shift() ?? '';
  const end = parts.length > 0 ? parts.pop() : '';
  return [header, ...parts.sort(), end ?? ''];
}

export function validateAllPlatformSvgAssets(assetsDir: string): {
  valid: boolean;
  errors: string[];
} {
  const errors: string[] = [];

  for (const manifest of ALL_ROBOT_PLATFORMS) {
    if (manifest.hasSimulation && !manifest.chassis) {
      errors.push(`Robot "${manifest.id}" has a simulation but no chassis`);
    }
  }

  for (const { owner, asset } of referencedChassisAssets()) {
    const fullPath = path.join(assetsDir, 'robot_chassis', asset.file);
    if (!fs.existsSync(fullPath)) {
      errors.push(`${owner}: missing SVG asset file: ${fullPath}`);
      continue;
    }
    let presentIds: Set<string>;
    try {
      const root = parseSvg(fs.readFileSync(fullPath, 'utf8'));
      errors.push(...validateSvgSecurity(`${owner}: chassis ${asset.file}`, root));
      presentIds = collectSvgIds(root);
    } catch (e) {
      errors.push(`${owner}: SVG asset "${asset.file}" is not valid SVG: ${(e as Error).message}`);
      continue;
    }
    const requiredIds = collectRequiredIds(asset.ids);
    for (const reqId of requiredIds) {
      if (!presentIds.has(reqId)) {
        errors.push(`${owner}: SVG asset "${asset.file}" is missing required anchor id="${reqId}"`);
      }
    }
  }

  // Size and pivot conventions, and the generated geometry being up to date
  const geometry = renderChassisGeometryModule(path.join(assetsDir, 'robot_chassis'));
  errors.push(...geometry.errors);
  const generated = fs.existsSync(GENERATED_GEOMETRY_PATH)
    ? fs.readFileSync(GENERATED_GEOMETRY_PATH, 'utf8')
    : '';
  // Entry order follows the platform order and doesn't affect the geometry
  const current = geometryModuleParts(generated);
  const expected = geometryModuleParts(geometry.source);
  if (
    geometry.errors.length === 0 &&
    (current.length !== expected.length || current.some((part, i) => part !== expected[i]))
  ) {
    errors.push('The generated chassis geometry is out of date; run `pnpm run generate:svg`.');
  }

  errors.push(...validateSimBackgrounds(path.join(assetsDir, 'backgrounds')));
  errors.push(...validateRobotViews(path.join(assetsDir, 'robot_views')));

  return { valid: errors.length === 0, errors };
}

/** Checks that every background exists and states its registered size in cm, like its `viewBox`. */
export function validateSimBackgrounds(backgroundsDir: string): string[] {
  const errors: string[] = [];
  for (const background of Object.values(SIM_BACKGROUNDS)) {
    const owner = `Background "${background.id}" (${background.file})`;
    const fullPath = path.join(backgroundsDir, background.file);
    if (!fs.existsSync(fullPath)) {
      errors.push(`${owner}: missing SVG asset file: ${fullPath}`);
      continue;
    }
    let root: Element;
    try {
      root = parseSvg(fs.readFileSync(fullPath, 'utf8'));
    } catch (e) {
      errors.push(`${owner}: not valid SVG: ${(e as Error).message}`);
      continue;
    }
    errors.push(...validateSvgSecurity(owner, root));
    const cm = (name: string) => {
      const value = root.getAttribute(name) ?? '';
      return /^\d+(\.\d+)?cm$/.test(value) ? Number(value.slice(0, -2)) : undefined;
    };
    const widthCm = cm('width');
    const heightCm = cm('height');
    if (widthCm !== background.widthCm || heightCm !== background.heightCm) {
      errors.push(
        `${owner}: root width/height must be "${background.widthCm}cm"/"${background.heightCm}cm"`,
      );
    }
    const viewBox = (root.getAttribute('viewBox') ?? '')
      .trim()
      .split(/[\s,]+/)
      .map(Number);
    if (viewBox.length !== 4 || viewBox.some(Number.isNaN)) {
      errors.push(`${owner}: has no valid viewBox`);
    } else if (
      Math.abs(viewBox[2] / viewBox[3] - background.widthCm / background.heightCm) >
      1e-3 * (background.widthCm / background.heightCm)
    ) {
      errors.push(`${owner}: real size does not match the aspect ratio of its viewBox`);
    }
  }
  return errors;
}

/** IDs of the SVG elements that `view` refers to. */
function robotViewElementIds(view: RobotView): string[] {
  const ids = [...(view.leds ?? []), ...(view.keys ?? []), ...(view.pins ?? [])].map(
    (item) => item.elementId,
  );
  for (const pin of view.pins ?? []) if (pin.groundElementId) ids.push(pin.groundElementId);
  if (view.matrix) ids.push(view.matrix.elementId);
  if (view.display) ids.push(view.display.elementId);
  return ids;
}

/** The robot views of all platforms, each labeled by the first robot that has it. */
function referencedRobotViews(): Array<{ owner: string; view: RobotView }> {
  const views = new Map<string, { owner: string; view: RobotView }>();
  for (const { id, robotView } of ALL_ROBOT_PLATFORMS) {
    const key = JSON.stringify(robotView);
    if (robotView && !views.has(key)) views.set(key, { owner: id, view: robotView });
  }
  return [...views.values()];
}

/** Checks that every robot view SVG exists, with its elements and one child per matrix LED. */
export function validateRobotViews(robotViewsDir: string): string[] {
  const errors: string[] = [];
  for (const { owner: robotId, view } of referencedRobotViews()) {
    const owner = `${robotId}: robot view ${view.file}`;
    const fullPath = path.join(robotViewsDir, view.file);
    if (!fs.existsSync(fullPath)) {
      errors.push(`${owner}: missing SVG asset file: ${fullPath}`);
      continue;
    }
    let root: Element;
    try {
      root = parseSvg(fs.readFileSync(fullPath, 'utf8'));
    } catch (e) {
      errors.push(`${owner}: not valid SVG: ${(e as Error).message}`);
      continue;
    }
    errors.push(...validateSvgSecurity(owner, root));
    const presentIds = collectSvgIds(root);
    for (const id of robotViewElementIds(view)) {
      if (!presentIds.has(id)) errors.push(`${owner}: missing element id="${id}"`);
    }
    const { matrix } = view;
    const matrixGroup = matrix && findById(root, matrix.elementId);
    if (matrix && matrixGroup) {
      const count = childElements(matrixGroup).length;
      if (count !== matrix.rows * matrix.columns) {
        errors.push(
          `${owner}: matrix group "${matrix.elementId}" has ${count} element children, ` +
            `expected ${matrix.rows} × ${matrix.columns} = ${matrix.rows * matrix.columns}`,
        );
      }
    }
  }
  return errors;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const assetsDir = path.resolve(process.cwd(), 'assets');
  const result = validateAllPlatformSvgAssets(assetsDir);
  if (!result.valid) {
    console.error('SVG validation failed:\n' + result.errors.join('\n'));
    process.exit(1);
  }
  console.log(
    `Validated all SVG anchor contracts across ${ALL_ROBOT_PLATFORMS.length} robot platforms.`,
  );
}
