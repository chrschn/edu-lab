import { SPIKE_COLOUR_NAMES } from '@edulab/platforms';
import { coloursByHex } from './colour_names.js';

/** The colours of the SPIKE palette as Pybricks colours, by upper-case hex value. */
export const PYBRICKS_COLOURS = coloursByHex(SPIKE_COLOUR_NAMES, (name) => `Color.${name}`);
