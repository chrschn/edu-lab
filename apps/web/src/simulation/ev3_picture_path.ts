import { EV3_PICTURE_DATA, isEv3Picture } from '@edulab/core-ast';
import type { Ev3Picture } from '@edulab/core-ast';

const WIDTH = 178;
const HEIGHT = 128;
const ROW_BYTES = 23;

const paths = new Map<Ev3Picture, string>();

/** SVG path data of the black pixels of a predefined EV3 picture, or '' for an unknown name. */
export function ev3PicturePath(picture: string): string {
  // The name comes from the simulation bytecode.
  if (!isEv3Picture(picture)) return '';
  let path = paths.get(picture);
  if (path === undefined) {
    path = decodePicture(atob(EV3_PICTURE_DATA[picture]));
    paths.set(picture, path);
  }
  return path;
}

/** One rectangle per horizontal run of set bits, which ev3dev draws black. */
function decodePicture(bytes: string): string {
  const pixelSet = (x: number, y: number) =>
    ((bytes.charCodeAt(y * ROW_BYTES + (x >> 3)) >> (x & 7)) & 1) === 1;
  const runs: string[] = [];
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; ) {
      if (!pixelSet(x, y)) {
        x++;
        continue;
      }
      const start = x;
      while (x < WIDTH && pixelSet(x, y)) x++;
      runs.push(`M${start} ${y}h${x - start}v1h${start - x}z`);
    }
  }
  return runs.join('');
}
