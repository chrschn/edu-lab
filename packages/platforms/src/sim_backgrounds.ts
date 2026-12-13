import type { RobotPluginManifest, SimBackgroundId } from '@edulab/protocol';

/** Floor image of the simulation and the scene's size, which its SVG states in cm as well. */
export interface SimBackground {
  id: SimBackgroundId;
  file: string;
  widthCm: number;
  heightCm: number;
}

/** All simulation backgrounds by ID. */
export const SIM_BACKGROUNDS: Readonly<Record<SimBackgroundId, SimBackground>> = {
  simple: { id: 'simple', file: 'simple.svg', widthCm: 243.33, heightCm: 153.33 },
  simple_small: {
    id: 'simple_small',
    file: 'simple_small.svg',
    widthCm: 121.665,
    heightCm: 76.665,
  },
  simple_edison: {
    id: 'simple_edison',
    file: 'simple_edison.svg',
    widthCm: 86.67,
    heightCm: 73.33,
  },
  draw: { id: 'draw', file: 'draw.svg', widthCm: 233.33, heightCm: 166.67 },
  roberta: { id: 'roberta', file: 'roberta.svg', widthCm: 391.33, heightCm: 246.67 },
  rescue: { id: 'rescue', file: 'rescue.svg', widthCm: 266.67, heightCm: 180 },
  blank: { id: 'blank', file: 'blank.svg', widthCm: 660, heightCm: 266.67 },
  math: { id: 'math', file: 'math.svg', widthCm: 233.33, heightCm: 166.67 },
  square: { id: 'square', file: 'square.svg', widthCm: 300, heightCm: 300 },
  maze: { id: 'maze', file: 'maze.svg', widthCm: 600, heightCm: 600 },
};

/** Backgrounds of robots whose manifest declares no `simBackgrounds`. */
const DEFAULT_SIM_BACKGROUNDS: readonly SimBackgroundId[] = [
  'simple',
  'draw',
  'roberta',
  'rescue',
  'blank',
  'math',
  'simple_small',
];

/** The backgrounds the simulation of `manifest` cycles through, the initial one first. */
export function simBackgroundsFor(manifest: RobotPluginManifest): SimBackground[] {
  return (manifest.simBackgrounds ?? DEFAULT_SIM_BACKGROUNDS).map((id) => SIM_BACKGROUNDS[id]);
}
