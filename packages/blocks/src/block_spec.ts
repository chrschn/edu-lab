/** Blockly-free description of every block's shape: its connections, inputs and fields. */
import { PREDEFINED_IMAGE_NAMES } from '@edulab/platforms';
import type {
  CodegenFeature,
  CodegenRuntime,
  DataType,
  RobotPluginManifest,
  RobotViewMatrix,
} from '@edulab/protocol';
import { ACTION_BLOCKS } from './action_blocks.js';
import { CONTROL_BLOCKS } from './control_blocks.js';
import {
  DEFAULT_IMAGE_MATRIX,
  FEATURE_BLOCKS,
  FEATURE_VARIANTS,
  matrixImageBlock,
} from './feature_blocks.js';
import { LIST_BLOCKS } from './list_blocks.js';
import type { NepoBlockJson } from './nepo_block_json.js';
import { NN_BLOCKS } from './nn_blocks.js';
import { SENSOR_BLOCKS } from './sensor_blocks.js';
import { playFileBlock, SOUND_BLOCKS } from './sound_blocks.js';
import { colourPickerBlock, VALUE_BLOCKS } from './value_blocks.js';

/**
 * How a field's value is chosen. `dropdown` fields have fixed `options`; `port`, `sensorType` and
 * `sensorArg` depend on the robot configuration, `variable` on the declared variables, `neuron`
 * on the neural network.
 */
export type BlockFieldKind =
  | 'dropdown'
  | 'text'
  | 'number'
  | 'checkbox'
  | 'colour'
  | 'variable'
  | 'port'
  | 'sensorType'
  | 'sensorArg'
  | 'neuron'
  | 'pixel';

export interface BlockFieldSpec {
  name: string;
  kind: BlockFieldKind;
  /** The values of a `dropdown`, or the only colours of a `colour` field. */
  options?: readonly string[];
  /** The value of a new block. */
  defaultValue?: string | number;
  /** Whether the block has the field only for some values of its other fields. */
  optional?: boolean;
}

export interface BlockInputSpec {
  name: string;
  kind: 'value' | 'statement';
  /** The types the input accepts; any if unset. */
  check?: readonly string[];
}

/** The `extraState` a block keeps, derived from its inputs and fields when it is created. */
export type BlockMutator =
  /** Inputs `IF<i>`/`DO<i>`; `extraState.elseIfCount` counts the branches beyond the first. */
  | 'if_branches'
  /** Inputs `WAIT<i>`/`DO<i>`; `extraState.waitCount` counts the branches beyond the first. */
  | 'wait_branches'
  /** Inputs `ADD<i>`; `extraState.itemCount`. */
  | 'list_items'
  /** A statement in the `REMOVE` mode, a value otherwise; `extraState.statement`. */
  | 'list_get_mode'
  /** A declaration input `ST` if there are declarations; `extraState.declare`. */
  | 'declarations'
  /** Inputs `ARG<i>` of the called function's signature, kept in `extraState`. */
  | 'call'
  /** Input `VALUE` only inside functions with a return value; `extraState.value`. */
  | 'if_return'
  /** Input `DIVISOR` only for `DIVISIBLE_BY`; the `extraState` is legacy mutation XML. */
  | 'divisor_input'
  /** The `OP` as legacy mutation XML in `extraState`. */
  | 'list_op';

export interface BlockSpec {
  type: string;
  /** Whether a statement can be above it. */
  previous: boolean;
  /** Whether a statement can follow it. */
  next: boolean;
  /** The types of its value; `null` for any type, unset for statement blocks. */
  output?: readonly string[] | null;
  inputs: readonly BlockInputSpec[];
  fields: readonly BlockFieldSpec[];
  mutator?: BlockMutator;
  /** The block's text with `%{BKY_…}` message references and `%<n>` for its arguments. */
  message: string;
}

/** What the blocks of a robot depend on. */
export interface BlockSpecContext {
  features: readonly CodegenFeature[];
  runtime?: CodegenRuntime;
  matrix?: Pick<RobotViewMatrix, 'rows' | 'columns' | 'dimmable'>;
  /** The only colours the robot's programs can use, or unset if it takes any. */
  colours?: readonly string[];
  dataTypes: readonly DataType[];
}

/** The context of a robot's blocks; `colours` come from `supportedColours` in core_ast. */
export function blockSpecContext(
  manifest: RobotPluginManifest,
  colours: readonly string[] | undefined,
): BlockSpecContext {
  return {
    features: manifest.codegen.features ?? [],
    runtime: manifest.codegen.runtime,
    matrix: manifest.robotView?.matrix,
    colours,
    dataTypes: manifest.dataTypes,
  };
}

const MUTATORS: Readonly<Record<string, BlockMutator>> = {
  edu_if_branches: 'if_branches',
  edu_wait_branches: 'wait_branches',
  edu_list_items: 'list_items',
  edu_list_get_mode: 'list_get_mode',
};

/** The field type of a variable reference, as the web app registers it. */
const VARIABLE_FIELD = 'field_edu_variable';

const ARRAY_PREFIX = 'Array_';

/** The element types of the robot's lists, in upper case as list blocks store them. */
const listTypes = (dataTypes: readonly DataType[]) =>
  dataTypes
    .filter((t) => t.startsWith(ARRAY_PREFIX))
    .map((t) => t.slice(ARRAY_PREFIX.length).toUpperCase());

const checkOf = (check: unknown): readonly string[] | undefined =>
  typeof check === 'string' ? [check] : Array.isArray(check) ? check.map(String) : undefined;

/** A JSON argument as a record, for reading its properties. */
function asRecord(arg: unknown): Record<string, unknown> {
  return typeof arg === 'object' && arg !== null ? Object.fromEntries(Object.entries(arg)) : {};
}

/** The values of a dropdown's `[label, value]` options. */
function optionValues(options: unknown): string[] {
  if (!Array.isArray(options)) return [];
  return options.flatMap((o: unknown) => (Array.isArray(o) && o.length > 1 ? [String(o[1])] : []));
}

/** The field of a JSON argument, or undefined for inputs and fields without a saved value. */
function fieldOf(
  arg: Record<string, unknown>,
  context: BlockSpecContext,
): BlockFieldSpec | undefined {
  const name = typeof arg.name === 'string' ? arg.name : undefined;
  if (!name) return undefined;
  switch (arg.type) {
    case 'field_dropdown': {
      const options = optionValues(arg.options);
      return { name, kind: 'dropdown', options, defaultValue: options[0] };
    }
    case 'field_input':
      return { name, kind: 'text', defaultValue: typeof arg.text === 'string' ? arg.text : '' };
    case 'field_number':
      return { name, kind: 'number', defaultValue: Number(arg.value ?? 0) };
    case 'field_checkbox':
      return { name, kind: 'checkbox', defaultValue: arg.checked === false ? 'FALSE' : 'TRUE' };
    case 'field_colour': {
      const options = Array.isArray(arg.colourOptions) ? arg.colourOptions.map(String) : undefined;
      return {
        name,
        kind: 'colour',
        ...(options && { options }),
        defaultValue: typeof arg.colour === 'string' ? arg.colour : undefined,
      };
    }
    case 'field_component_port':
      return { name, kind: 'port' };
    case 'field_neuron':
      return { name, kind: 'neuron' };
    case 'field_list_type': {
      const options = listTypes(context.dataTypes);
      return { name, kind: 'dropdown', options, defaultValue: options[0] };
    }
    case 'field_predefined_image':
      return {
        name,
        kind: 'dropdown',
        options: PREDEFINED_IMAGE_NAMES,
        defaultValue: PREDEFINED_IMAGE_NAMES[0],
      };
    case 'field_sensor_type':
      return { name, kind: 'sensorType' };
    case 'field_sensor_arg':
      // The generic sensor block shows a port or slot only for the sensor types that have one.
      return { name, kind: 'sensorArg', optional: true };
    case 'field_pixel':
      return { name, kind: 'pixel', defaultValue: '' };
    case VARIABLE_FIELD:
      return { name, kind: 'variable' };
    default:
      // The image toolbar's brush and buttons are not part of the program.
      return undefined;
  }
}

/** The spec of a block in Blockly's JSON format. */
export function specFromJson(def: NepoBlockJson, context: BlockSpecContext): BlockSpec {
  const inputs: BlockInputSpec[] = [];
  const fields: BlockFieldSpec[] = [];
  for (const raw of def.args0 ?? []) {
    const arg = asRecord(raw);
    const name = typeof arg.name === 'string' ? arg.name : '';
    if (arg.type === 'input_value') inputs.push({ name, kind: 'value', check: checkOf(arg.check) });
    else if (arg.type === 'input_statement') {
      inputs.push({ name, kind: 'statement', check: checkOf(arg.check) });
    } else {
      const field = fieldOf(arg, context);
      if (field) fields.push(field);
    }
  }
  // The extension adds the choice between floating and braking for robots that can let a motor float.
  if (
    def.extensions?.includes('edu_motor_stop_mode') &&
    context.features.includes('motor-stop-mode')
  ) {
    fields.push({
      name: 'MODE',
      kind: 'dropdown',
      options: ['FLOAT', 'NONFLOAT'],
      defaultValue: 'FLOAT',
    });
  }
  const mutator = def.mutator ? MUTATORS[def.mutator] : undefined;
  return {
    type: def.type,
    previous: def.previousStatement !== undefined,
    next: def.nextStatement !== undefined,
    ...(def.output !== undefined && { output: def.output === null ? null : [def.output] }),
    inputs,
    fields,
    ...(mutator && { mutator }),
    message: def.message0,
  };
}

const value = (name: string, check?: string): BlockInputSpec => ({
  name,
  kind: 'value',
  ...(check && { check: [check] }),
});
const statement = (name: string): BlockInputSpec => ({ name, kind: 'statement' });
const dropdown = (name: string, options: readonly string[]): BlockFieldSpec => ({
  name,
  kind: 'dropdown',
  options,
  defaultValue: options[0],
});
const variable: BlockFieldSpec = { name: 'VAR', kind: 'variable' };

/** A value block's spec. */
function valueSpec(
  type: string,
  output: string | null,
  inputs: BlockInputSpec[],
  fields: BlockFieldSpec[],
  message: string,
  mutator?: BlockMutator,
): BlockSpec {
  return {
    type,
    previous: false,
    next: false,
    output: output === null ? null : [output],
    inputs,
    fields,
    ...(mutator && { mutator }),
    message,
  };
}

/** A statement block's spec. */
function statementSpec(
  type: string,
  inputs: BlockInputSpec[],
  fields: BlockFieldSpec[],
  message: string,
  mutator?: BlockMutator,
): BlockSpec {
  return { type, previous: true, next: true, inputs, fields, ...(mutator && { mutator }), message };
}

/** Blockly's built-in blocks, and the blocks the web app defines in code. */
function codeDefinedSpecs(context: BlockSpecContext): BlockSpec[] {
  const dataType = dropdown('TYPE', context.dataTypes);
  return [
    statementSpec(
      'controls_repeat_ext',
      [value('TIMES', 'Number'), statement('DO')],
      [],
      '%{BKY_CONTROLS_REPEAT_TITLE}',
    ),
    statementSpec(
      'controls_whileUntil',
      [value('BOOL', 'Boolean'), statement('DO')],
      [dropdown('MODE', ['WHILE', 'UNTIL'])],
      '%1 %2',
    ),
    {
      type: 'controls_flow_statements',
      previous: true,
      next: false,
      inputs: [],
      fields: [dropdown('FLOW', ['BREAK', 'CONTINUE'])],
      message: '%1',
    },
    valueSpec(
      'logic_compare',
      'Boolean',
      [value('A'), value('B')],
      [dropdown('OP', ['EQ', 'NEQ', 'LT', 'LTE', 'GT', 'GTE'])],
      '%1 %2 %3',
    ),
    valueSpec(
      'logic_operation',
      'Boolean',
      [value('A', 'Boolean'), value('B', 'Boolean')],
      [dropdown('OP', ['AND', 'OR'])],
      '%1 %2 %3',
    ),
    valueSpec(
      'logic_negate',
      'Boolean',
      [value('BOOL', 'Boolean')],
      [],
      '%{BKY_LOGIC_NEGATE_TITLE}',
    ),
    valueSpec('logic_boolean', 'Boolean', [], [dropdown('BOOL', ['TRUE', 'FALSE'])], '%1'),
    valueSpec('logic_null', null, [], [], '%{BKY_LOGIC_NULL}'),
    valueSpec(
      'logic_ternary',
      null,
      [value('IF', 'Boolean'), value('THEN'), value('ELSE')],
      [],
      '%{BKY_LOGIC_TERNARY_CONDITION} %1 %{BKY_LOGIC_TERNARY_IF_TRUE} %2 %{BKY_LOGIC_TERNARY_IF_FALSE} %3',
    ),
    valueSpec(
      'math_number',
      'Number',
      [],
      [{ name: 'NUM', kind: 'number', defaultValue: 0 }],
      '%1',
    ),
    valueSpec(
      'math_arithmetic',
      'Number',
      [value('A', 'Number'), value('B', 'Number')],
      [dropdown('OP', ['ADD', 'MINUS', 'MULTIPLY', 'DIVIDE', 'POWER'])],
      '%1 %2 %3',
    ),
    valueSpec(
      'math_single',
      'Number',
      [value('NUM', 'Number')],
      [dropdown('OP', ['ROOT', 'ABS', 'NEG', 'LN', 'LOG10', 'EXP', 'POW10'])],
      '%1 %2',
    ),
    valueSpec(
      'math_trig',
      'Number',
      [value('NUM', 'Number')],
      [dropdown('OP', ['SIN', 'COS', 'TAN', 'ASIN', 'ACOS', 'ATAN'])],
      '%1 %2',
    ),
    valueSpec(
      'math_constant',
      'Number',
      [],
      [dropdown('CONSTANT', ['PI', 'E', 'GOLDEN_RATIO', 'SQRT2', 'SQRT1_2', 'INFINITY'])],
      '%1',
    ),
    valueSpec(
      'math_number_property',
      'Boolean',
      [value('NUMBER_TO_CHECK', 'Number'), value('DIVISOR', 'Number')],
      [
        dropdown('PROPERTY', [
          'EVEN',
          'ODD',
          'PRIME',
          'WHOLE',
          'POSITIVE',
          'NEGATIVE',
          'DIVISIBLE_BY',
        ]),
      ],
      '%1 %2',
      'divisor_input',
    ),
    statementSpec(
      'math_change',
      [value('DELTA', 'Number')],
      [variable],
      '%{BKY_MATH_CHANGE_TITLE}',
    ),
    valueSpec(
      'math_round',
      'Number',
      [value('NUM', 'Number')],
      [dropdown('OP', ['ROUND', 'ROUNDUP', 'ROUNDDOWN'])],
      '%1 %2',
    ),
    valueSpec(
      'math_on_list',
      'Number',
      [value('LIST', 'Array')],
      [dropdown('OP', ['SUM', 'MIN', 'MAX', 'AVERAGE', 'MEDIAN', 'MODE', 'STD_DEV', 'RANDOM'])],
      '%1 %2',
      'list_op',
    ),
    valueSpec(
      'math_modulo',
      'Number',
      [value('DIVIDEND', 'Number'), value('DIVISOR', 'Number')],
      [],
      '%{BKY_MATH_MODULO_TITLE}',
    ),
    valueSpec(
      'math_constrain',
      'Number',
      [value('VALUE', 'Number'), value('LOW', 'Number'), value('HIGH', 'Number')],
      [],
      '%{BKY_MATH_CONSTRAIN_TITLE}',
    ),
    valueSpec(
      'math_random_int',
      'Number',
      [value('FROM', 'Number'), value('TO', 'Number')],
      [],
      '%{BKY_MATH_RANDOM_INT_TITLE}',
    ),
    valueSpec('math_random_float', 'Number', [], [], '%{BKY_MATH_RANDOM_FLOAT_TITLE_RANDOM}'),
    valueSpec('text', 'String', [], [{ name: 'TEXT', kind: 'text', defaultValue: '' }], '"%1"'),
    statementSpec('robText_append', [value('TEXT')], [variable], '%{BKY_TEXT_APPEND_TITLE}'),
    valueSpec('variables_get', null, [], [variable], '%1'),
    statementSpec('variables_set', [value('VALUE')], [variable], '%{BKY_VARIABLES_SET}'),
    {
      type: 'robControls_start',
      previous: false,
      next: true,
      inputs: [statement('ST')],
      fields: [],
      mutator: 'declarations',
      message: '%{BKY_START_PROGRAM}',
    },
    statementSpec(
      'robGlobalVariables_declare',
      [value('VALUE')],
      [{ name: 'VAR', kind: 'text', defaultValue: 'item' }, dataType],
      '%{BKY_VARIABLES_TITLE} %1 : %2 ← %3',
    ),
    statementSpec(
      'robLocalVariables_declare',
      [],
      [{ name: 'VAR', kind: 'text', defaultValue: 'x' }, dataType],
      '%{BKY_VARIABLES_TITLE} %1 : %2',
    ),
    {
      type: 'robProcedures_defnoreturn',
      previous: false,
      next: false,
      inputs: [statement('ST'), statement('STACK')],
      fields: [{ name: 'NAME', kind: 'text', defaultValue: 'doSomething' }],
      mutator: 'declarations',
      message: '%{BKY_PROCEDURES_DEF_TITLE} %1',
    },
    {
      type: 'robProcedures_defreturn',
      previous: false,
      next: false,
      inputs: [statement('ST'), statement('STACK'), value('RETURN')],
      fields: [{ name: 'NAME', kind: 'text', defaultValue: 'doSomething' }, dataType],
      mutator: 'declarations',
      message: '%{BKY_PROCEDURES_DEF_TITLE} %1',
    },
    statementSpec(
      'robProcedures_ifreturn',
      [value('CONDITION', 'Boolean'), value('VALUE')],
      [],
      '%{BKY_CONTROLS_IF_MSG_IF} %1 %{BKY_PROCEDURES_DEFRETURN_RETURN} %2',
      'if_return',
    ),
    statementSpec('robProcedures_callnoreturn', [], [], '%1', 'call'),
    valueSpec('robProcedures_callreturn', null, [], [], '%1', 'call'),
  ];
}

/** The JSON definitions for a robot: the feature variants it has, and its dynamic blocks. */
function jsonDefinitions(context: BlockSpecContext): NepoBlockJson[] {
  const defs = [
    ...ACTION_BLOCKS,
    ...SOUND_BLOCKS,
    ...SENSOR_BLOCKS,
    ...CONTROL_BLOCKS,
    ...VALUE_BLOCKS,
    ...LIST_BLOCKS,
    ...NN_BLOCKS,
    ...FEATURE_BLOCKS,
  ].map(
    (def) =>
      FEATURE_VARIANTS.find(
        (v) => v.block.type === def.type && context.features.includes(v.feature),
      )?.block ?? def,
  );
  return [
    ...defs,
    playFileBlock(context.runtime),
    colourPickerBlock(context.colours),
    matrixImageBlock(context.matrix ?? DEFAULT_IMAGE_MATRIX),
  ];
}

/** The specs of all NEPO and built-in blocks for a robot, by block type. */
export function blockSpecs(context: BlockSpecContext): ReadonlyMap<string, BlockSpec> {
  const specs = new Map<string, BlockSpec>();
  for (const def of jsonDefinitions(context)) specs.set(def.type, specFromJson(def, context));
  for (const spec of codeDefinedSpecs(context)) specs.set(spec.type, spec);
  return specs;
}
