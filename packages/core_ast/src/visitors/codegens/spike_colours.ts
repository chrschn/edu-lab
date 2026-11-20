import { SPIKE_COLOUR_NAMES } from '@edulab/platforms';
import type { SpikeColourName } from '@edulab/platforms';
import { coloursByHex } from './colour_names.js';

/** LEGO firmware name of a SPIKE colour, as a Python expression. */
function firmwareColour(name: SpikeColourName): string {
  if (name === 'NONE') return 'None';
  // The firmware calls magenta pink.
  return `'${name === 'MAGENTA' ? 'pink' : name.toLowerCase()}'`;
}

/** The colours of the SPIKE palette as LEGO firmware colour names, by upper-case hex value. */
export const SPIKE_COLOURS = coloursByHex(SPIKE_COLOUR_NAMES, firmwareColour);
