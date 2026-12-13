import { EV3_COLOUR_NAMES, MOVE_COLOUR_NAMES, SPIKE_COLOUR_NAMES } from '@edulab/platforms';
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

/** The firmware's names of the SPIKE colours it names differently. */
const SPIKE_FIRMWARE_NAMES: Readonly<Partial<Record<SpikeColourName, string>>> = {
  NONE: 'UNKNOWN',
  VIOLET: 'PURPLE',
  CYAN: 'TURQUOISE',
};

/** The colours of the EV3 colour sensor, by the upper-case hex value of their colour constant. */
export const EV3_COLOURS = coloursByHex(EV3_COLOUR_NAMES, (name) => name);

/** The colours of the SPIKE palette in the LEGO firmware's `color` module, by upper-case hex value. */
export const SPIKE_COLOURS = coloursByHex(
  SPIKE_COLOUR_NAMES,
  (name) => `color.${SPIKE_FIRMWARE_NAMES[name] ?? name}`,
);

/** The colours of the SPIKE palette as Pybricks colours, by upper-case hex value. */
export const PYBRICKS_COLOURS = coloursByHex(SPIKE_COLOUR_NAMES, (name) => `Color.${name}`);

/** The colours of the BOOST Color & Distance sensor as Pybricks colours, by upper-case hex value. */
export const MOVE_HUB_COLOURS = coloursByHex(MOVE_COLOUR_NAMES, (name) => `Color.${name}`);

/** The colours of the EV3 colour sensor as Pybricks colours, by upper-case hex value. */
export const PYBRICKS_EV3_COLOURS = coloursByHex(EV3_COLOUR_NAMES, (name) => `Color.${name}`);
