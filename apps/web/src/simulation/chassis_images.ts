/** Chassis SVG images of the simulation, with the unused sensors removed and readings filled in. */
const CHASSIS_SVG_LOADERS = new Map(
  Object.entries(
    import.meta.glob<string>('../../../../packages/platforms/assets/robot_chassis/*.svg', {
      query: '?raw',
      import: 'default',
    }),
  ).map(([path, load]) => [path.slice(path.lastIndexOf('/') + 1), load]),
);

/** Chassis images by SVG file and element states; `undefined` while the SVG is being fetched. */
const images = new Map<string, HTMLImageElement | undefined>();

/** The image last returned for each SVG file and hidden elements, whatever the fills. */
const lastShown = new Map<string, HTMLImageElement>();

function styledSvg(
  source: string,
  hiddenElementIds: readonly string[],
  fills: Readonly<Record<string, string>>,
): string {
  const doc = new DOMParser().parseFromString(source, 'image/svg+xml');
  for (const id of hiddenElementIds) doc.getElementById(id)?.remove();
  for (const [id, fill] of Object.entries(fills)) {
    const element = doc.getElementById(id);
    if (!element) continue;
    // Shapes inside a group and `style` declarations would override a fill on the element alone
    for (const e of [element, ...Array.from(element.querySelectorAll('*'))]) {
      e.setAttribute('fill', fill);
      if (e instanceof SVGElement) e.style.setProperty('fill', fill);
    }
  }
  return new XMLSerializer().serializeToString(doc);
}

function loadedImage(
  file: string,
  hiddenElementIds: readonly string[],
  fills: Readonly<Record<string, string>>,
): HTMLImageElement | undefined {
  const fillKey = Object.entries(fills)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([id, fill]) => `${id}=${fill}`)
    .join(',');
  // Each combination is loaded as an image once, so the renderer only has to draw it.
  const key = `${file}#${hiddenElementIds.join(',')}#${fillKey}`;
  if (!images.has(key)) {
    images.set(key, undefined);
    void CHASSIS_SVG_LOADERS.get(file)?.().then((source) => {
      const image = new Image();
      image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(styledSvg(source, hiddenElementIds, fills))}`;
      images.set(key, image);
    });
  }
  const image = images.get(key);
  return image?.complete && image.naturalWidth > 0 ? image : undefined;
}

/** The chassis SVG `file` without `hiddenElementIds`, with `fills`; `undefined` until loaded. */
export function getChassisImage(
  file: string,
  hiddenElementIds: readonly string[],
  fills: Readonly<Record<string, string>> = {},
): HTMLImageElement | undefined {
  const baseKey = `${file}#${hiddenElementIds.join(',')}`;
  const image = loadedImage(file, hiddenElementIds, fills);
  if (image) {
    lastShown.set(baseKey, image);
    return image;
  }
  // While new fills load, the last image stands in, so sensors don't flash back to their color.
  return lastShown.get(baseKey) ?? loadedImage(file, hiddenElementIds, {});
}
