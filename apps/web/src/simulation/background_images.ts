/** Background SVG images of the simulation, for the canvas and for the color and line sensors. */
import type { Rgb, SimulationScene } from '@edulab/simulator';
const BACKGROUND_SVG_URLS = new Map(
  Object.entries(
    import.meta.glob<string>('../../../../packages/platforms/assets/backgrounds/*.svg', {
      query: '?url',
      import: 'default',
    }),
  ).map(([path, load]) => [path.slice(path.lastIndexOf('/') + 1), load]),
);

/** Background images by SVG file; `undefined` while the SVG is being fetched. */
const images = new Map<string, HTMLImageElement | undefined>();

/** The last rasterization of each background. */
const rasters = new Map<string, HTMLCanvasElement>();

function loadedImage(file: string): HTMLImageElement | undefined {
  if (!images.has(file)) {
    images.set(file, undefined);
    void BACKGROUND_SVG_URLS.get(file)?.().then((url) => {
      const image = new Image();
      image.src = url;
      images.set(file, image);
    });
  }
  const image = images.get(file);
  return image?.complete && image.naturalWidth > 0 ? image : undefined;
}

/** The background SVG `file` rasterized at `width` × `height` px, or `undefined` until loaded. */
export function getBackgroundImage(
  file: string,
  width: number,
  height: number,
): HTMLCanvasElement | undefined {
  const image = loadedImage(file);
  if (!image) return undefined;
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  // Complex backgrounds are slow to draw, so they are rasterized again only for a new size.
  let raster = rasters.get(file);
  if (raster?.width !== w || raster.height !== h) {
    raster = document.createElement('canvas');
    raster.width = w;
    raster.height = h;
    raster.getContext('2d')?.drawImage(image, 0, 0, w, h);
    rasters.set(file, raster);
  }
  return raster;
}

/** Resolution at which color and line sensors see the background. */
const GROUND_PX_PER_CM = 3;

/** Pixels of each background, rasterized on white at {@link GROUND_PX_PER_CM}, for sensors. */
const groundPixels = new Map<string, ImageData>();

function loadedGroundPixels(
  file: string,
  widthCm: number,
  heightCm: number,
): ImageData | undefined {
  const cached = groundPixels.get(file);
  if (cached) return cached;
  const image = loadedImage(file);
  if (!image) return undefined;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(widthCm * GROUND_PX_PER_CM));
  canvas.height = Math.max(1, Math.round(heightCm * GROUND_PX_PER_CM));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return undefined;
  // Transparent parts of a background are white floor.
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
  groundPixels.set(file, pixels);
  return pixels;
}

/** Lets color and line sensors read the background of `scene`. */
export function attachBackgroundSampler(scene: SimulationScene): void {
  const { background, width, height } = scene;
  if (!background) return;
  scene.groundSampler = (x, y, radius): Rgb | undefined => {
    const pixels = loadedGroundPixels(background.file, width, height);
    // No color (white floor) until the image has loaded; then the average in the circle.
    if (!pixels) return undefined;
    const sx = pixels.width / width;
    const sy = pixels.height / height;
    const cx = x * sx;
    const cy = y * sy;
    const r = Math.max(radius * sx, 0.5);
    let red = 0;
    let green = 0;
    let blue = 0;
    let count = 0;
    for (let py = Math.floor(cy - r); py <= Math.ceil(cy + r); py++) {
      for (let px = Math.floor(cx - r); px <= Math.ceil(cx + r); px++) {
        if (px < 0 || py < 0 || px >= pixels.width || py >= pixels.height) continue;
        if ((px + 0.5 - cx) ** 2 + (py + 0.5 - cy) ** 2 > r * r) continue;
        const i = (py * pixels.width + px) * 4;
        red += pixels.data[i];
        green += pixels.data[i + 1];
        blue += pixels.data[i + 2];
        count++;
      }
    }
    return count > 0 ? [red / count, green / count, blue / count] : undefined;
  };
}
