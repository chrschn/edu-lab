import { EV3_COLOUR_NAMES, SPIKE_COLOUR_NAMES } from '@edulab/platforms';
import type { SpikeColourName } from '@edulab/platforms';

/** The colours of a palette by upper-case hex value, each name written by `format`. */
function coloursByHex<Name extends string>(
  names: Readonly<Record<string, Name>>,
  format: (name: Name) => string,
): Readonly<Record<string, string>> {
  return Object.fromEntries(
    Object.entries(names).map(([hex, name]) => [hex.toUpperCase(), format(name)]),
  );
}

/** LEGO firmware name of a SPIKE colour, as a Python expression. */
function spikeFirmwareColour(name: SpikeColourName): string {
  if (name === 'NONE') return 'None';
  // The firmware calls magenta pink.
  return `'${name === 'MAGENTA' ? 'pink' : name.toLowerCase()}'`;
}

/** The colours of the EV3 colour sensor, by the upper-case hex value of their colour constant. */
export const EV3_COLOURS = coloursByHex(EV3_COLOUR_NAMES, (name) => name);

/** The colours of the SPIKE palette as LEGO firmware colour names, by upper-case hex value. */
export const SPIKE_COLOURS = coloursByHex(SPIKE_COLOUR_NAMES, spikeFirmwareColour);

/** The colours of the SPIKE palette as Pybricks colours, by upper-case hex value. */
export const PYBRICKS_COLOURS = coloursByHex(SPIKE_COLOUR_NAMES, (name) => `Color.${name}`);
