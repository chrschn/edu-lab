/** The block list of the AI chat buddy's prompt: one DSL signature per toolbox block. */
import type { BlockFieldSpec, BlockInputSpec, BlockSpec } from '@edulab/blocks';
import { t } from '@edulab/i18n';
import type { ConfigurationModel, RobotPluginManifest, Tier } from '@edulab/protocol';
import { filterToolboxPlacements, showsSubcategories } from '../visitors/validator_visitor.js';
import type { DslContext } from './dsl_context.js';
import { resolveMessages } from './messages.js';

/** Blocks the DSL writes with a syntax of its own, which the prompt explains instead. */
const SYNTAX_BLOCKS: ReadonlySet<string> = new Set([
  'math_number',
  'text',
  'logic_boolean',
  'logic_null',
  'robColour_picker',
  'variables_get',
  'variables_set',
  'math_arithmetic',
  'math_modulo',
  'logic_compare',
  'logic_operation',
  'logic_negate',
  'mbedImage_image',
  'robProcedures_defnoreturn',
  'robProcedures_defreturn',
  'robProcedures_callnoreturn',
  'robProcedures_callreturn',
  'robProcedures_ifreturn',
]);

/** How the DSL writes the syntax blocks the user names by their toolbox label. */
const SYNTAX_FORMS: Readonly<Record<string, string>> = {
  variables_get: '$name',
  variables_set: '$name = value',
  mbedImage_image: 'image("#...#", …)',
  robProcedures_defnoreturn: 'def name():',
  robProcedures_defreturn: 'def name() -> Type:',
  robProcedures_callnoreturn: 'call name()',
  robProcedures_callreturn: 'call name() -> Type',
  robProcedures_ifreturn: 'return_if(condition, value)',
};

/** What the block list adds about editing a block in the toolbox, by block type. */
function editHint(type: string, locale: string): string | undefined {
  if (type === 'mbedImage_image') return 'click its picture to draw it';
  if (type === 'robColour_picker') return 'the colours of the colour picker';
  if (type === 'robActions_play_note') return 'the note block: FREQUENCE is the pitch of a note';
  if (type === 'mbedImage_get_image') {
    const edit = t('IMAGE_EDIT_AS_MATRIX', undefined, locale);
    return `to draw it, right-click it and choose "${edit}", which turns it into an image to draw`;
  }
  return undefined;
}

/** What the block list adds about the values a block returns. */
function valueHint(spec: BlockSpec, locale: string): string | undefined {
  const modes = spec.fields.find((f) => f.name === 'MODE')?.options ?? [];
  // The EV3 infrared sensor, the only one that seeks the remote as a beacon.
  if (spec.type === 'robSensors_infrared_getSample' && modes.includes('PRESENCE')) {
    return (
      'DISTANCE: how near an object is, 0 to 100, not in cm; ' +
      `PRESENCE (shown as "${t('MODE_SEEK', undefined, locale)}"): ` +
      'the IR remote as a beacon (its top button on), a list of 8 numbers, ' +
      'heading in degrees (about -75 to 75, right is positive) and distance (0 to 100) ' +
      'for channels 1 to 4 in turn, so items 0 and 1 are channel 1; ' +
      'a distance of -128 means no beacon on that channel; the simulation has no beacon'
    );
  }
  if (spec.type === 'robSensors_irremote_getSample') {
    return (
      'whether a button of the IR remote is pressed; MODE is the button (LEFT is the red side, ' +
      'RIGHT the blue, BEACON stays on until pressed again), SLOT the channel 1 to 4 set with the ' +
      "remote's red switch; in the simulation, the robot window has the remote"
    );
  }
  return undefined;
}

/** The value an input's default shadow writes, if it is a literal. */
function defaultLiteral(value: unknown, locale: string): string | undefined {
  if (typeof value !== 'object' || value === null || !('shadow' in value)) return undefined;
  const shadow = value.shadow;
  if (typeof shadow !== 'object' || shadow === null || !('type' in shadow)) return undefined;
  const fields: Record<string, unknown> =
    'fields' in shadow && typeof shadow.fields === 'object' && shadow.fields !== null
      ? Object.fromEntries(Object.entries(shadow.fields))
      : {};
  switch (shadow.type) {
    case 'math_number':
      return typeof fields.NUM === 'number' || typeof fields.NUM === 'string'
        ? String(fields.NUM)
        : '0';
    case 'text':
      return JSON.stringify(
        resolveMessages(typeof fields.TEXT === 'string' ? fields.TEXT : '', locale),
      );
    case 'logic_boolean':
      return fields.BOOL === 'FALSE' ? 'false' : 'true';
    case 'robColour_picker':
      return typeof fields.COLOUR === 'string' ? fields.COLOUR.toLowerCase() : undefined;
    default:
      return undefined;
  }
}

/** Numeric dropdowns with more options than this show only their range, e.g. pitches. */
const MAX_LISTED_NUMBERS = 12;

function fieldSignature(field: BlockFieldSpec): string {
  switch (field.kind) {
    case 'dropdown': {
      const options = field.options ?? [];
      const numeric = options.every((o) => o.trim() !== '' && Number.isFinite(Number(o)));
      if (numeric && options.length > MAX_LISTED_NUMBERS)
        return `${field.name}: ${options[0]}…${options.at(-1)}`;
      return `${field.name}: ${options.join('|')}`;
    }
    case 'checkbox':
      return `${field.name}: TRUE|FALSE`;
    case 'number':
      return `${field.name}: number`;
    case 'text':
      return `${field.name}: "text"`;
    case 'colour':
      return `${field.name}: ${field.options ? field.options.join('|') : '#rrggbb'}`;
    case 'variable':
      return '$variable';
    case 'port':
    case 'sensorArg':
      return `${field.name}: port`;
    case 'sensorType':
      return `${field.name}: sensor`;
    case 'neuron':
      return `${field.name}: neuron`;
    case 'pixel':
      return field.name;
  }
}

/** The type an input accepts, as the signature writes it. */
const typeOf = (input: BlockInputSpec) => (input.check ? input.check.join('|') : 'any');

/** The block's label in the locale: `%{BKY_…}` translated, arguments as `…`. */
function label(spec: BlockSpec, locale: string): string | undefined {
  const text = resolveMessages(spec.message, locale)
    .replace(/%\d+/g, '…')
    .replace(/\s+/g, ' ')
    .trim();
  // Blockly's own messages are not in the lab's dictionaries; placeholders alone say nothing.
  return text.includes('%{BKY_') || !/\p{L}/u.test(text) ? undefined : text;
}

/** The signature of a block, e.g. `motorDiff_on(DIRECTION: FOREWARD|BACKWARD, POWER: Number = 30)`. */
function signature(
  spec: BlockSpec,
  name: string,
  defaults: Readonly<Record<string, unknown>>,
  locale: string,
): string {
  const params = spec.fields
    .filter((f) => f.kind !== 'pixel')
    .sort((a, b) => Number(b.kind === 'variable') - Number(a.kind === 'variable'))
    .map(fieldSignature);
  for (const input of spec.inputs) {
    if (input.kind !== 'value') continue;
    const fallback = defaultLiteral(defaults[input.name], locale);
    params.push(`${input.name}: ${typeOf(input)}${fallback === undefined ? '' : ` = ${fallback}`}`);
  }
  if (spec.mutator === 'list_items') params.push('ADD: [items]');
  if (spec.mutator === 'if_branches') params.push('IF1: Boolean, …');
  if (spec.mutator === 'wait_branches') params.push('WAIT1: Boolean, …');
  const call = params.length > 0 ? `${name}(${params.join(', ')})` : name;

  const bodies = spec.inputs
    .filter((i) => i.kind === 'statement' && !(i.name === 'ST' && spec.mutator === 'declarations'))
    .map((i) => i.name);
  if (spec.mutator === 'if_branches')
    bodies.splice(1, 0, 'DO1…', ...(bodies.includes('ELSE') ? [] : ['ELSE']));
  if (spec.mutator === 'wait_branches') bodies.push('DO1…');
  const output =
    spec.output === undefined ? '' : ` -> ${spec.output === null ? 'any' : spec.output.join('|')}`;
  // A block with one body indents it; one with several labels each.
  const body = bodies.length === 0 ? '' : bodies.length === 1 ? ':' : `: ${bodies.join(', ')}`;
  const statementOnly = spec.mutator === 'list_get_mode' ? ' (a statement with MODE: REMOVE)' : '';
  return `${call}${output}${body}${statementOnly}`;
}

/** The toolbox's name of a category, with its subcategory after a slash. */
export function categoryHeading(
  manifest: RobotPluginManifest,
  category: string,
  subcategory: string,
  locale: string,
): string {
  const custom = manifest.customCategories.find((c) => c.id === category);
  const key = custom?.nameI18nKey ?? `TOOLBOX_${category}`;
  const name = t(key, undefined, locale);
  const heading = name === key ? category : name;
  if (!subcategory) return heading;
  const subKey = `SUBCATEGORY_${subcategory.toUpperCase()}`;
  const sub = t(subKey, undefined, locale);
  return `${heading} / ${sub === subKey ? subcategory : sub}`;
}

export interface DslSignatureOptions {
  locale?: string;
  activeExtensions?: string[];
  /** The toolbox tier the user sees; the list has the expert tier's blocks in any case. */
  tier?: Tier;
}

/** Marks a block that only the expert tier's toolbox shows. */
export const EXPERT_ONLY_MARK = '[expert]';

/** The reference of a category in a chat answer, e.g. `ACTION` or `ACTION/DRIVE`. */
export function categoryRef(category: string, subcategory?: string): string {
  return subcategory ? `${category}/${subcategory}` : category;
}

export interface DslSignatures {
  text: string;
  /** The headings by their category references, see {@link categoryRef}. */
  categories: Map<string, string>;
}

/**
 * The text of {@link printDslSignatures}, with the headings of its categories by reference.
 */
export function dslSignatures(
  manifest: RobotPluginManifest,
  configuration: ConfigurationModel,
  context: DslContext,
  options: DslSignatureOptions = {},
): DslSignatures {
  const locale = options.locale ?? 'en';
  const tier = options.tier ?? 'expert';
  const placements = (shown: Tier) =>
    filterToolboxPlacements(manifest, configuration, shown, options.activeExtensions);
  // In the beginner tier, its own blocks come first, so a block it shows isn't marked; the
  // expert-only ones follow, marked, for the buddy to point to the expert tier.
  const beginner = tier === 'beginner' ? placements('beginner') : [];
  const beginnerTypes = new Set(beginner.map((p) => p.blockType));
  // The toolbox has a colour picker for each colour of the robot's palette.
  const palette = placements('expert').flatMap((p) => {
    const hex = p.blockType === 'robColour_picker' ? p.defaultFields?.COLOUR : undefined;
    return typeof hex === 'string' ? [hex.toLowerCase()] : [];
  });
  // The categories that the expert tier splits into subcategories.
  const expert = placements('expert');
  const split = new Set(
    expert
      .map((p) => p.category)
      .filter((category) => showsSubcategories(expert.filter((p) => p.category === category))),
  );
  // Categories, then their subcategories, in toolbox order; '' holds the blocks without one.
  const byCategory = new Map<string, Map<string, string[]>>();
  const seen = new Set<string>();
  for (const placement of [...beginner, ...placements('expert')]) {
    const spec = context.specs.get(placement.blockType);
    if (!spec || seen.has(spec.type)) continue;
    // A syntax block shows its DSL form, so the buddy knows its label and category.
    const form =
      spec.type === 'robColour_picker'
        ? palette.length > 0
          ? palette.join('|')
          : undefined
        : SYNTAX_FORMS[spec.type];
    if (SYNTAX_BLOCKS.has(spec.type) && form === undefined) continue;
    seen.add(spec.type);
    const line =
      form ??
      signature(spec, context.names.nameOf(spec.type), placement.defaultInputs ?? {}, locale);
    const text = label(spec, locale);
    const hint = editHint(spec.type, locale);
    const values = valueHint(spec, locale);
    const comment = [
      ...(text ? [`"${text}"`] : []),
      ...(hint ? [`(${hint})`] : []),
      ...(values ? [`(${values})`] : []),
      ...(tier === 'beginner' && !beginnerTypes.has(spec.type) ? [EXPERT_ONLY_MARK] : []),
    ].join(' ');
    // Only the expert tier groups a category's blocks by subcategory.
    const subcategory =
      tier === 'expert' && split.has(placement.category) ? (placement.subcategory ?? '') : '';
    const groups = byCategory.get(placement.category) ?? new Map<string, string[]>();
    byCategory.set(placement.category, groups);
    const lines = groups.get(subcategory) ?? [];
    groups.set(subcategory, lines);
    lines.push(comment ? `${line}  # ${comment}` : line);
  }
  const categories = new Map<string, string>();
  const text = [...byCategory]
    .flatMap(([category, groups]) =>
      [...groups].map(([subcategory, lines]) => {
        const ref = categoryRef(category, subcategory);
        const heading = categoryHeading(manifest, category, subcategory, locale);
        categories.set(ref, heading);
        return [`# ${heading} [[cat:${ref}]]`, ...lines].join('\n');
      }),
    )
    .join('\n\n');
  return { text, categories };
}

/**
 * The signatures of the blocks of the robot's toolbox, under the toolbox's category names in the
 * locale and the tier with their `[[cat:…]]` references, with the block's label in the locale as
 * a comment.
 */
export function printDslSignatures(
  manifest: RobotPluginManifest,
  configuration: ConfigurationModel,
  context: DslContext,
  options: DslSignatureOptions = {},
): string {
  return dslSignatures(manifest, configuration, context, options).text;
}
