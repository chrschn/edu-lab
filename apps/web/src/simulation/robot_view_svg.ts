/** Inlined robot view SVGs, with prefixed IDs, buttons marked with their ports, and lit LEDs. */
import { matrixLedOrder } from '@edulab/platforms';
import type { MatrixLedBox } from '@edulab/platforms';
import type { RobotView } from '@edulab/protocol';
import type { RobotViewState } from './robot_view_state.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

const ROBOT_VIEW_PREFIX = 'edu-rv-';

/** Attribute of button elements with the ports they press, separated by commas. */
export const KEY_PORTS_ATTRIBUTE = 'data-edu-keys';

/** Attribute of touchable pin elements with the port of their pin. */
export const PIN_PORT_ATTRIBUTE = 'data-edu-pin';

/** Attribute of pin elements with the ID of the ground pin touched along with them. */
export const PIN_GROUND_ATTRIBUTE = 'data-edu-pin-ground';

const GLOW_FILTER_ID = `${ROBOT_VIEW_PREFIX}glow`;

/** Blur of the glow, relative to the size of the LED. */
const GLOW_BLUR = 0.15;

const SHAPE_SELECTOR = 'path, rect, circle, ellipse, polygon, polyline';
const DISALLOWED_SVG_TAGS: ReadonlySet<string> = new Set([
  'script',
  'foreignobject',
  'iframe',
  'object',
  'embed',
]);

/** Strips `@import` and non-fragment `url(...)` references from CSS text. */
function sanitizeCss(css: string): string {
  return css
    .replace(/@import\b[^;]*(?:;|$)/gi, '')
    .replace(/url\(\s*(['"]?)(?!#)[^)]*\1\s*\)/gi, 'none');
}

/** Removes active content, event handlers, and external URLs before inlining an SVG into the DOM. */
function sanitizeSvgElement(svg: Element): void {
  for (const element of Array.from(svg.querySelectorAll('*'))) {
    if (DISALLOWED_SVG_TAGS.has(element.localName.toLowerCase())) {
      element.remove();
    }
  }
  for (const element of [svg, ...Array.from(svg.querySelectorAll('*'))]) {
    for (const attribute of Array.from(element.attributes)) {
      const name = attribute.localName.toLowerCase();
      if (name.startsWith('on')) {
        element.removeAttributeNode(attribute);
        continue;
      }
      if (name === 'href' && !attribute.value.trim().startsWith('#')) {
        element.removeAttributeNode(attribute);
        continue;
      }
      if (name === 'style') {
        const cleaned = sanitizeCss(attribute.value);
        if (cleaned !== attribute.value) attribute.value = cleaned;
      } else if (/^\s*(?:javascript|vbscript|data):/i.test(attribute.value)) {
        element.removeAttributeNode(attribute);
      }
    }
    if (element.localName.toLowerCase() === 'style' && element.textContent) {
      element.textContent = sanitizeCss(element.textContent);
    }
  }
}

function svgElement(doc: Document, name: string, attributes: Record<string, string | number>) {
  const element = doc.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, String(value));
  return element;
}

/** Prefixes all IDs and class names of `svg` and the references to them. */
function prefixIdsAndClasses(svg: Element): void {
  const ids = new Set<string>();
  for (const element of Array.from(svg.querySelectorAll('[id]'))) {
    ids.add(element.id);
    element.id = ROBOT_VIEW_PREFIX + element.id;
  }
  const prefixUrls = (text: string) =>
    text.replace(/url\(\s*(['"]?)#([^'")\s]+)\1\s*\)/g, (match, _quote, id: string) =>
      ids.has(id) ? `url(#${ROBOT_VIEW_PREFIX}${id})` : match,
    );
  for (const element of [svg, ...Array.from(svg.querySelectorAll('*'))]) {
    for (const attribute of Array.from(element.attributes)) {
      let value = prefixUrls(attribute.value);
      if (attribute.localName === 'href' && ids.has(value.slice(1))) {
        value = `#${ROBOT_VIEW_PREFIX}${value.slice(1)}`;
      } else if (attribute.localName === 'class') {
        value = value
          .split(/\s+/)
          .filter(Boolean)
          .map((name) => ROBOT_VIEW_PREFIX + name)
          .join(' ');
      }
      if (value !== attribute.value) attribute.value = value;
    }
  }
  for (const style of Array.from(svg.querySelectorAll('style'))) {
    style.textContent = prefixUrls(style.textContent ?? '').replace(
      /\.(-?[_a-zA-Z][\w-]*)/g,
      `.${ROBOT_VIEW_PREFIX}$1`,
    );
  }
}

/** Glow around the shape, sized relative to it so that it suits LEDs of any size. */
function glowFilter(doc: Document): Element {
  const filter = svgElement(doc, 'filter', {
    id: GLOW_FILTER_ID,
    primitiveUnits: 'objectBoundingBox',
    x: '-50%',
    y: '-50%',
    width: '200%',
    height: '200%',
  });
  filter.appendChild(
    svgElement(doc, 'feGaussianBlur', { stdDeviation: GLOW_BLUR, result: 'blur' }),
  );
  const merge = filter.appendChild(svgElement(doc, 'feMerge', {}));
  merge.appendChild(svgElement(doc, 'feMergeNode', { in: 'blur' }));
  merge.appendChild(svgElement(doc, 'feMergeNode', { in: 'SourceGraphic' }));
  return filter;
}

/** Markup of the SVG `source` of `view`, ready to be inlined and updated by a painter. */
export function prepareRobotViewSvg(source: string, view: RobotView): string {
  const doc = new DOMParser().parseFromString(source, 'image/svg+xml');
  const svg = doc.documentElement;
  sanitizeSvgElement(svg);
  prefixIdsAndClasses(svg);
  // Without a viewBox, the size is given in px.
  const length = (name: string) => Number((svg.getAttribute(name) ?? '0').replace(/px$/, ''));
  if (!svg.hasAttribute('viewBox')) {
    svg.setAttribute('viewBox', `0 0 ${length('width')} ${length('height')}`);
  }
  svg.removeAttribute('width');
  svg.removeAttribute('height');
  svg.setAttribute('class', 'edu-robot-view-svg');
  svg.appendChild(svgElement(doc, 'defs', {})).appendChild(glowFilter(doc));
  for (const key of view.keys ?? []) {
    const element = svg.querySelector(`#${CSS.escape(ROBOT_VIEW_PREFIX + key.elementId)}`);
    element?.setAttribute(KEY_PORTS_ATTRIBUTE, key.ports.join(','));
    element?.classList.add('edu-robot-view-key');
  }
  for (const pin of view.pins ?? []) {
    const element = svg.querySelector(`#${CSS.escape(ROBOT_VIEW_PREFIX + pin.elementId)}`);
    element?.setAttribute(PIN_PORT_ATTRIBUTE, pin.port);
    element?.classList.add('edu-robot-view-pin');
    if (!pin.groundElementId) continue;
    const ground = svg.querySelector(`#${CSS.escape(ROBOT_VIEW_PREFIX + pin.groundElementId)}`);
    if (ground) element?.setAttribute(PIN_GROUND_ATTRIBUTE, ground.id);
    ground?.classList.add('edu-robot-view-ground');
  }
  return new XMLSerializer().serializeToString(svg);
}

/** Bounding box of `element` in the user units of its SVG, where the matrix is upright. */
function boxInSvg(element: SVGGraphicsElement): MatrixLedBox {
  const box = element.getBBox();
  const matrix = element.getCTM() ?? new DOMMatrix();
  const corners = [
    [box.x, box.y],
    [box.x + box.width, box.y],
    [box.x, box.y + box.height],
    [box.x + box.width, box.y + box.height],
  ].map(([x, y]) => new DOMPoint(x, y).matrixTransform(matrix));
  const xs = corners.map((p) => p.x);
  const ys = corners.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

/** Element that is recolored while lit, restoring the inline fills and filter it had. */
class Light {
  private readonly shapes: SVGElement[];
  private readonly fills: string[];
  private readonly filter: string;
  private color: string | undefined;

  constructor(private readonly element: SVGElement) {
    const inner = Array.from(element.querySelectorAll<SVGElement>(SHAPE_SELECTOR));
    this.shapes = element.matches(SHAPE_SELECTOR) ? [element, ...inner] : inner;
    this.fills = this.shapes.map((shape) => shape.style.getPropertyValue('fill'));
    this.filter = element.style.getPropertyValue('filter');
  }

  /** Lights it in `color`, or restores the SVG's look for `undefined`. */
  show(color: string | undefined): void {
    if (color === this.color) return;
    this.color = color;
    this.shapes.forEach((shape, i) => setStyle(shape, 'fill', color ?? this.fills[i]));
    setStyle(this.element, 'filter', color ? `url(#${GLOW_FILTER_ID})` : this.filter);
  }
}

function setStyle(element: SVGElement, property: string, value: string): void {
  if (value) element.style.setProperty(property, value);
  else element.style.removeProperty(property);
}

/** Updates an inlined robot view SVG to show a {@link RobotViewState}. */
export class RobotViewPainter {
  /** Matrix LEDs by row and column. */
  private readonly cells: Light[][] = [];
  private readonly leds: Array<Light | undefined>;
  private readonly display: Element | null;
  /** What the display shows, to repaint it only when it changes. */
  private shownDisplay: string | undefined;

  constructor(
    host: Element,
    private readonly view: RobotView,
  ) {
    const byId = (id: string) => host.querySelector(`#${CSS.escape(ROBOT_VIEW_PREFIX + id)}`);
    const group = view.matrix && byId(view.matrix.elementId);
    if (view.matrix && group instanceof SVGGraphicsElement) {
      const leds = Array.from(group.children).filter((e) => e instanceof SVGGraphicsElement);
      const order = matrixLedOrder(leds.map(boxInSvg), view.matrix.rows, view.matrix.columns);
      this.cells = order.map((row) => row.map((i) => new Light(leds[i])));
    }
    this.leds = (view.leds ?? []).map(({ elementId }) => {
      const element = byId(elementId);
      return element instanceof SVGElement ? new Light(element) : undefined;
    });
    this.display = view.display ? byId(view.display.elementId) : null;
  }

  paint(state: RobotViewState): void {
    const colors = this.view.matrix?.colors ?? [];
    this.cells.forEach((row, r) =>
      row.forEach((cell, c) => {
        const level = state.matrix?.[r]?.[c] ?? 0;
        cell.show(level > 0 ? colors[level - 1] : undefined);
      }),
    );
    state.leds.forEach((color, i) => this.leds[i]?.show(color));
    this.paintDisplay(state);
  }

  private paintDisplay({ lines, picture }: RobotViewState): void {
    const { display } = this;
    const shown = picture
      ? `picture:${picture.name}:${picture.x}:${picture.y}`
      : `text:${lines.join('\n')}`;
    if (!display || shown === this.shownDisplay) return;
    this.shownDisplay = shown;
    if (picture) {
      display.replaceChildren(
        svgElement(display.ownerDocument, 'path', {
          d: this.view.display?.pictures?.[picture.name] ?? '',
          transform: `translate(${picture.x}, ${picture.y})`,
        }),
      );
      return;
    }
    const lineHeight = this.view.display?.lineHeight ?? 0;
    display.replaceChildren(
      ...lines.map((line, i) => {
        const element = display.ownerDocument.createElementNS(SVG_NS, 'text');
        element.setAttribute('x', '0');
        element.setAttribute('y', String((i + 1) * lineHeight));
        element.setAttribute('style', 'white-space: pre');
        element.textContent = line;
        return element;
      }),
    );
  }
}
