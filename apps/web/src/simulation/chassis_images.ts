/** Chassis SVG images of the simulation, with the unused sensors removed and readings filled in. */
const CHASSIS_SVG_LOADERS = new Map(
  Object.entries(
    import.meta.glob<string>('../../../../packages/platforms/assets/robot_chassis/*.svg', {
      query: '?raw',
      import: 'default',
    }),
  ).map(([path, load]) => [path.slice(path.lastIndexOf('/') + 1), load]),
);

/** Colors of the LEDs of a chassis display by child index; `undefined` keeps the SVG's look. */
export interface ChassisMatrixFills {
  elementId: string;
  fills: ReadonlyArray<string | undefined>;
}

/** Maximum rendered chassis bitmaps kept in memory (LRU-evicted). */
const MAX_CHASSIS_IMAGE_CACHE = 128;
const MAX_LAST_SHOWN_CACHE = 32;

/** Chassis images by SVG file and element states; `undefined` while the SVG is being fetched. */
const images = new Map<string, HTMLImageElement | undefined>();

/** The image last returned for each SVG file and hidden elements, whatever the fills. */
const lastShown = new Map<string, HTMLImageElement>();

function fillElement(element: Element, fill: string): void {
  // Shapes inside a group and `style` declarations would override a fill on the element alone
  for (const e of [element, ...Array.from(element.querySelectorAll('*'))]) {
    e.setAttribute('fill', fill);
    if (e instanceof SVGElement) e.style.setProperty('fill', fill);
  }
}

function styledSvg(
  source: string,
  hiddenElementIds: readonly string[],
  fills: Readonly<Record<string, string>>,
  matrix: ChassisMatrixFills | undefined,
): string {
  const doc = new DOMParser().parseFromString(source, 'image/svg+xml');
  for (const id of hiddenElementIds) doc.getElementById(id)?.remove();
  for (const [id, fill] of Object.entries(fills)) {
    const element = doc.getElementById(id);
    if (element) fillElement(element, fill);
  }
  const leds = matrix ? Array.from(doc.getElementById(matrix.elementId)?.children ?? []) : [];
  leds.forEach((led, i) => {
    const fill = matrix?.fills[i];
    if (fill) fillElement(led, fill);
  });
  return new XMLSerializer().serializeToString(doc);
}

function loadedImage(
  file: string,
  hiddenElementIds: readonly string[],
  fills: Readonly<Record<string, string>>,
  matrix?: ChassisMatrixFills,
): HTMLImageElement | undefined {
  const fillKey = Object.entries(fills)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([id, fill]) => `${id}=${fill}`)
    .join(',');
  // Each combination is loaded as an image once, so the renderer only has to draw it.
  const matrixKey = matrix ? Array.from(matrix.fills, (fill) => fill ?? '').join(',') : '';
  const key = `${file}#${hiddenElementIds.join(',')}#${fillKey}#${matrixKey}`;
  if (images.has(key)) {
    const existing = images.get(key);
    images.delete(key);
    images.set(key, existing);
  } else {
    while (images.size >= MAX_CHASSIS_IMAGE_CACHE) {
      const oldest = images.keys().next().value;
      if (oldest === undefined) break;
      images.delete(oldest);
    }
    images.set(key, undefined);
    void CHASSIS_SVG_LOADERS.get(file)?.().then((source) => {
      const image = new Image();
      image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(styledSvg(source, hiddenElementIds, fills, matrix))}`;
      if (images.has(key)) images.set(key, image);
    });
  }
  const image = images.get(key);
  return image?.complete && image.naturalWidth > 0 ? image : undefined;
}

/** The chassis SVG w/o `hiddenElementIds`, with `fills` and `matrix` lit; `undefined` until loaded. */
export function getChassisImage(
  file: string,
  hiddenElementIds: readonly string[],
  fills: Readonly<Record<string, string>> = {},
  matrix?: ChassisMatrixFills,
): HTMLImageElement | undefined {
  const baseKey = `${file}#${hiddenElementIds.join(',')}`;
  const image = loadedImage(file, hiddenElementIds, fills, matrix);
  if (image) {
    lastShown.delete(baseKey);
    if (lastShown.size >= MAX_LAST_SHOWN_CACHE) {
      const oldest = lastShown.keys().next().value;
      if (oldest !== undefined) lastShown.delete(oldest);
    }
    lastShown.set(baseKey, image);
    return image;
  }
  // While new fills load, the last image stands in, so sensors don't flash back to their color.
  return lastShown.get(baseKey) ?? loadedImage(file, hiddenElementIds, {});
}
