/** Short block names of the DSL, mapped one to one to the block types. */

/** Prefixes that only name the block family; the first that matches is replaced. */
const PREFIX_RULES: ReadonlyArray<readonly [prefix: string, replacement: string]> = [
  ['robActions_', ''],
  ['mbedActions_', ''],
  // All sensors keep a marker, so `sensor_colour_get` isn't taken for a colour value.
  ['robSensors_', 'sensor_'],
  ['robControls_', 'controls_'],
  ['robLists_', 'lists_'],
  ['robText_', 'text_'],
  ['robColour_', 'colour_'],
  ['mbedImage_', 'image_'],
  ['robCommunication_', 'comm_'],
  ['mbedCommunication_', 'radio_'],
  ['robProcedures_', 'procedures_'],
];

/** The DSL name of a block type by the trimming rules, ignoring collisions. */
export function trimBlockType(type: string): string {
  // MakeCode blocks keep their type.
  if (type.startsWith('pxt_')) return type;
  const rule = PREFIX_RULES.find(([prefix]) => type.startsWith(prefix));
  let name = rule ? rule[1] + type.slice(rule[0].length) : type;
  if (name.endsWith('_getSample')) name = `${name.slice(0, -'_getSample'.length)}_get`;
  // A word repeated as first and last segment collapses: `image_image`, `image_get_image`.
  const segments = name.split('_');
  if (segments.length > 1 && segments[0] === segments[segments.length - 1]) {
    name = segments.slice(0, -1).join('_');
  }
  return name;
}

/** The DSL names of a set of block types; a name that two types share stays the full type. */
export class BlockNames {
  private readonly byType = new Map<string, string>();
  private readonly byName = new Map<string, string>();

  constructor(types: Iterable<string>) {
    const unique = [...new Set(types)];
    const claims = new Map<string, number>();
    for (const type of unique) {
      const name = trimBlockType(type);
      claims.set(name, (claims.get(name) ?? 0) + 1);
    }
    const typeSet = new Set(unique);
    for (const type of unique) {
      const trimmed = trimBlockType(type);
      // A trimmed name must neither be shared nor be another type's full name.
      const name =
        claims.get(trimmed) === 1 && (trimmed === type || !typeSet.has(trimmed)) ? trimmed : type;
      this.byType.set(type, name);
      this.byName.set(name, type);
    }
    // Full types are understood too, unless a short name stands for another type.
    for (const type of unique) if (!this.byName.has(type)) this.byName.set(type, type);
  }

  /** The DSL name of a type; unknown types keep their type. */
  nameOf(type: string): string {
    return this.byType.get(type) ?? type;
  }

  /** The block type of a DSL name, if it names one of the types. */
  typeOf(name: string): string | undefined {
    return this.byName.get(name);
  }
}
