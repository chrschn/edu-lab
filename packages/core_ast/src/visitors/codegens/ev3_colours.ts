import { EV3_COLOUR_NAMES } from '@edulab/platforms';
import { coloursByHex } from './colour_names.js';

/** The colours of the EV3 colour sensor, by the upper-case hex value of their colour constant. */
export const EV3_COLOURS = coloursByHex(EV3_COLOUR_NAMES, (name) => name);
