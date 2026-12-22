import * as fs from 'node:fs';
import * as path from 'node:path';
import { ALL_ROBOT_PLATFORMS, getRequiredPlatformManifest } from '@edulab/platforms';
import { loadLocale } from '@edulab/i18n';
import { beforeAll, describe, expect, it } from 'vitest';
import type {
  BlocklyBlockState,
  BlocklyWorkspaceState,
  DslBlockState,
  DslContext,
} from '../index.js';
import {
  BlockNames,
  dslContext,
  migrateLegacyXml,
  parseBlocklyWorkspaceToAst,
  parseDsl,
  printDslBlocks,
  printDslProgram,
  printDslSignatures,
  robotOffersPlacement,
  trimBlockType,
} from '../index.js';

const FIXTURES = path.resolve(import.meta.dirname, 'fixtures/legacy_programs');

/** Blocks of the legacy test programs that no robot offers. */
const TEST_ONLY_BLOCKS = new Set(['text_comment', 'robActions_assert']);

/** The legacy programs with the robot to read them for. */
function legacyPrograms(): Array<[name: string, file: string, robot: string]> {
  const programs: Array<[string, string, string]> = [];
  for (const [dir, robot] of [
    ['calliope/common', 'calliope2017NoBlue'],
    ['calliope/robot', 'calliope2017NoBlue'],
    ['spike_pybricks', 'spikePybricks'],
  ] as const) {
    for (const file of fs.readdirSync(path.join(FIXTURES, dir))) {
      if (file.endsWith('.xml'))
        programs.push([`${dir}/${file}`, path.join(FIXTURES, dir, file), robot]);
    }
  }
  return programs;
}

/** The block without the test-only statements below it and in its inputs. */
function withoutTestBlocks(block: BlocklyBlockState): BlocklyBlockState | undefined {
  if (TEST_ONLY_BLOCKS.has(block.type)) {
    return block.next?.block ? withoutTestBlocks(block.next.block) : undefined;
  }
  const next = block.next?.block ? withoutTestBlocks(block.next.block) : undefined;
  const inputs = Object.fromEntries(
    Object.entries(block.inputs ?? {}).map(([name, input]) => {
      const child = input.block ? withoutTestBlocks(input.block) : undefined;
      return [name, { ...input, block: child }];
    }),
  );
  return { ...block, inputs, next: next ? { block: next } : undefined };
}

/** The indexed inputs each mutator adds. */
const MUTATOR_INPUTS: Readonly<Record<string, RegExp>> = {
  list_items: /^ADD\d+$/,
  if_branches: /^(IF|DO)\d+$/,
  wait_branches: /^(WAIT|DO)\d+$/,
  call: /^ARG\d+$/,
};

/**
 * The block as the editor loads it, without the fields and inputs it doesn't have and with colours
 * in lower case, and with the toolbox defaults that the DSL means by leaving a parameter out.
 */
function asLoaded(block: BlocklyBlockState, context: DslContext): BlocklyBlockState {
  const spec = context.specs.get(block.type);
  const placement = context.placements.get(block.type);
  const next = block.next?.block ? { block: asLoaded(block.next.block, context) } : undefined;
  const loadInput = (input: { block?: BlocklyBlockState; shadow?: BlocklyBlockState }) => ({
    ...(input.block && { block: asLoaded(input.block, context) }),
    ...(input.shadow && { shadow: asLoaded(input.shadow, context) }),
  });
  if (!spec) {
    const inputs = Object.fromEntries(
      Object.entries(block.inputs ?? {}).map(([n, i]) => [n, loadInput(i)] as const),
    );
    return { ...block, inputs, next };
  }
  const fields: Record<string, unknown> = {};
  for (const field of spec.fields) {
    const fallback =
      field.optional || field.kind === 'variable'
        ? undefined
        : (placement?.defaultFields?.[field.name] ?? field.defaultValue);
    const value = block.fields?.[field.name] ?? fallback;
    if (value === undefined) continue;
    fields[field.name] =
      field.kind === 'colour' && typeof value === 'string' ? value.toLowerCase() : value;
  }
  const extra = MUTATOR_INPUTS[spec.mutator ?? ''];
  const inputs: Record<string, { block?: BlocklyBlockState; shadow?: BlocklyBlockState }> = {};
  for (const [name, input] of Object.entries(block.inputs ?? {})) {
    if (spec.inputs.some((i) => i.name === name) || extra?.test(name)) {
      inputs[name] = loadInput(input);
    }
  }
  for (const [name, value] of Object.entries(placement?.defaultInputs ?? {})) {
    const empty = !inputs[name]?.block && !inputs[name]?.shadow;
    if (empty && !(spec.mutator === 'list_items' && /^ADD\d+$/.test(name))) {
      const copy: unknown = JSON.parse(JSON.stringify(value));
      if (typeof copy === 'object' && copy !== null) inputs[name] = copy;
    }
  }
  // Without a mutator, the editor ignores the extra state of legacy programs.
  const extraState = spec.mutator ? block.extraState : undefined;
  return { ...block, fields, inputs, next, extraState };
}

let ids = 0;

/** The parsed blocks as Blockly would save them, with IDs. */
function savedState(block: DslBlockState): BlocklyBlockState {
  const inputs = Object.fromEntries(
    Object.entries(block.inputs ?? {}).map(([name, input]) => [
      name,
      {
        ...(input.block && { block: savedState(input.block) }),
        ...(input.shadow && { shadow: savedState(input.shadow) }),
      },
    ]),
  );
  return {
    type: block.type,
    id: `b${++ids}`,
    ...(block.fields && { fields: block.fields }),
    ...(typeof block.extraState === 'object' && { extraState: block.extraState }),
    ...(block.inputs && { inputs }),
    ...(block.next && { next: { block: savedState(block.next.block) } }),
  };
}

function workspaceOf(blocks: readonly DslBlockState[]): BlocklyWorkspaceState {
  return { blocks: { languageVersion: 0, blocks: blocks.map(savedState) } };
}

/** The AST without block IDs and source positions, to compare programs. */
function semantic(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(semantic);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !['meta', 'startMeta', 'blockId', 'robot'].includes(key))
      .map(([key, v]) => [key, semantic(v)]),
  );
}

function parseOk(text: string, context: DslContext) {
  const result = parseDsl(text, context);
  expect(result.errors).toEqual([]);
  return result;
}

describe('DSL block names', () => {
  it('trims the family prefixes and sample suffixes', () => {
    expect(trimBlockType('robActions_motorDiff_turn_for')).toBe('motorDiff_turn_for');
    expect(trimBlockType('robSensors_ultrasonic_getSample')).toBe('sensor_ultrasonic_get');
    expect(trimBlockType('robSensors_getSample')).toBe('sensor_get');
    expect(trimBlockType('mbedImage_image')).toBe('image');
    expect(trimBlockType('mbedImage_get_image')).toBe('image_get');
    expect(trimBlockType('logic_compare')).toBe('logic_compare');
    expect(trimBlockType('pxt_led_plot')).toBe('pxt_led_plot');
  });

  it('map every robot block to a name of its own', () => {
    for (const manifest of ALL_ROBOT_PLATFORMS) {
      const context = dslContext(manifest);
      const types = [...context.specs.keys()];
      const names = types.map((t) => context.names.nameOf(t));
      expect(new Set(names).size, manifest.id).toBe(types.length);
      for (const type of types) expect(context.names.typeOf(context.names.nameOf(type))).toBe(type);
      // The trimming rules alone need no fallback for the placed blocks.
      for (const { blockType } of manifest.programmingBlocks) {
        expect(context.names.nameOf(blockType), blockType).toBe(trimBlockType(blockType));
      }
    }
  });

  it('keeps the full type of names that two types share', () => {
    const names = new BlockNames(['robCommunication_sendBlock', 'comm_sendBlock']);
    expect(names.nameOf('robCommunication_sendBlock')).toBe('robCommunication_sendBlock');
    expect(names.typeOf('comm_sendBlock')).toBe('comm_sendBlock');
  });
});

describe('DSL context', () => {
  it('holds only the blocks the robot offers, with their first offered placement', () => {
    for (const manifest of ALL_ROBOT_PLATFORMS) {
      const context = dslContext(manifest);
      for (const placement of manifest.programmingBlocks) {
        const first = manifest.programmingBlocks.find(
          (p) => p.blockType === placement.blockType && robotOffersPlacement(manifest, p),
        );
        expect(context.placements.get(placement.blockType), placement.blockType).toBe(first);
        expect(context.available.has(placement.blockType), placement.blockType).toBe(
          first !== undefined,
        );
      }
    }
  });

  it('takes the defaults of the placement the robot offers', () => {
    const imageInput = (robot: string): unknown =>
      dslContext(getRequiredPlatformManifest(robot)).placements.get(
        'robActions_display_picture_new',
      )?.defaultInputs?.['VALUE'];
    expect(imageInput('calliope2017NoBlue')).toEqual({ block: { type: 'mbedImage_image' } });
    expect(dslContext(getRequiredPlatformManifest('ev3dev')).available).not.toContain(
      'mbedImage_get_image',
    );
  });
});

describe('DSL round trip', () => {
  it.each(legacyPrograms())('prints and parses %s to the same program', (_name, file, robot) => {
    const manifest = getRequiredPlatformManifest(robot);
    const { programWorkspace } = migrateLegacyXml(fs.readFileSync(file, 'utf-8'), manifest.id);
    const blocks = programWorkspace.blocks.blocks.flatMap((b) => withoutTestBlocks(b) ?? []);
    const original: BlocklyWorkspaceState = {
      ...programWorkspace,
      blocks: { languageVersion: 0, blocks },
    };
    // Legacy programs may hold blocks that the robot's toolbox no longer offers.
    const robotContext = dslContext(manifest);
    const context: DslContext = { ...robotContext, available: new Set(robotContext.specs.keys()) };

    const first = printDslProgram(original, context).text;
    const parsed = parseOk(first, context);
    const second = printDslProgram(workspaceOf(parsed.blocks), context).text;
    // Parsing fills in the toolbox defaults once; after that, the text stays the same.
    expect(printDslProgram(workspaceOf(parseOk(second, context).blocks), context).text).toBe(
      second,
    );

    const meta = { edulabMeta: { robot } };
    expect(
      semantic(parseBlocklyWorkspaceToAst({ ...workspaceOf(parsed.blocks), ...meta })),
    ).toEqual(
      semantic(
        parseBlocklyWorkspaceToAst({
          ...meta,
          blocks: { languageVersion: 0, blocks: blocks.map((b) => asLoaded(b, context)) },
        }),
      ),
    );
  });
});

describe('DSL snippets', () => {
  const ev3 = dslContext(getRequiredPlatformManifest('ev3dev'));
  const calliope = dslContext(getRequiredPlatformManifest('calliope2017NoBlue'));

  it('prints a program with references, bodies and operators', () => {
    const program = parseOk(
      [
        'start',
        '  var $n: Number = 0',
        '  controls_loopForever',
        '    controls_if(IF0: sensor_touch_get(SENSORPORT: 1) == true)',
        '      DO0:',
        '        $n = $n + 1',
        '      ELSE:',
        '        motorDiff_stop',
      ].join('\n'),
      ev3,
    );
    const { text, refs } = printDslProgram(workspaceOf(program.blocks), ev3);
    expect(text).toBe(
      [
        '#1 start',
        '#2   var $n: Number = 0',
        '#3   controls_loopForever:',
        '#4     controls_ifElse(IF0: sensor_touch_get(SENSORPORT: 1) == true):',
        '         DO0:',
        '#5         $n = $n + 1',
        '         ELSE:',
        '#6         motorDiff_stop',
      ].join('\n'),
    );
    expect(refs.size).toBe(6);
  });

  it('marks an empty body, so blocks below it read as after it', () => {
    const program = parseOk(
      ['start', '  controls_repeat_ext(TIMES: 4)', '  motorDiff_stop'].join('\n'),
      ev3,
    );
    const { text } = printDslProgram(workspaceOf(program.blocks), ev3);
    expect(text).toBe(
      [
        '#1 start',
        '#2   controls_repeat_ext(TIMES: 4):',
        '       # empty',
        '#3   motorDiff_stop',
      ].join('\n'),
    );
    // The printed program parses to the same blocks: the stop stays below the loop.
    expect(printDslProgram(workspaceOf(parseOk(text, ev3).blocks), ev3).text).toBe(text);
  });

  it('reads a body label with its statement on the same line', () => {
    const { blocks } = parseOk(
      ['controls_if(IF0: true):', '  DO0: motorDiff_stop'].join('\n'),
      ev3,
    );
    expect(blocks[0]?.inputs?.DO0?.block?.type).toBe('robActions_motorDiff_stop');
  });

  it('takes the closest option of a long numeric dropdown, like a pitch', () => {
    const { blocks } = parseOk('play_note(DURATION: 500, FREQUENCE: 262)', ev3);
    expect(blocks[0]?.fields?.FREQUENCE).toBe('261.626');
    expect(parseDsl('play_note(DURATION: 500, FREQUENCE: 2000)', ev3).errors).not.toEqual([]);
  });

  it('reads the unlabelled body of an if with one condition as its first branch', () => {
    const { blocks } = parseOk(['controls_if(IF0: true):', '  motorDiff_stop'].join('\n'), ev3);
    expect(blocks[0]?.type).toBe('robControls_if');
    expect(blocks[0]?.inputs?.DO0?.block?.type).toBe('robActions_motorDiff_stop');
  });

  it('reads a block without parameters but with a colon as a block, not a label', () => {
    const { blocks } = parseOk(
      ['controls_repeat_ext(TIMES: 2):', '  controls_loopForever:', '    motorDiff_stop'].join(
        '\n',
      ),
      ev3,
    );
    expect(blocks[0]?.inputs?.DO?.block?.type).toBe('robControls_loopForever');
  });

  it('derives the extra state of branches, lists and functions', () => {
    const { blocks } = parseOk(
      [
        'var $l: Array_Number = lists_create_with(LIST_TYPE: NUMBER, ADD: [])',
        'def twice($x: Number) -> Number:',
        '  return_if($x < 0, 0)',
        '  return $x * 2',
        'controls_if(IF0: true, IF1: false)',
        '  DO0:',
        '    $l = lists_create_with(LIST_TYPE: NUMBER, ADD: [1, call twice(2), _])',
        '  DO1:',
        '    $l = lists_create_with(LIST_TYPE: NUMBER, ADD: [])',
      ].join('\n'),
      ev3,
    );
    const [def, branch] = blocks;
    expect(def?.type).toBe('robProcedures_defreturn');
    expect(def?.extraState).toEqual({ declare: true });
    expect(def?.inputs?.STACK?.block?.extraState).toEqual({ value: 1 });
    expect(branch?.type).toBe('robControls_if');
    expect(branch?.extraState).toEqual({ elseIfCount: 1 });
    const list = branch?.inputs?.DO0?.block?.inputs?.VALUE?.block;
    expect(list?.extraState).toEqual({ itemCount: 3 });
    expect(branch?.inputs?.DO1?.block?.inputs?.VALUE?.block?.extraState).toEqual({ itemCount: 0 });
    expect(list?.inputs?.ADD1?.block?.extraState).toEqual({
      name: 'twice',
      args: [{ name: 'x', type: 'Number' }],
      output_type: 'Number',
    });
  });

  it('returns the declarations of a snippet and fills in the toolbox defaults', () => {
    const result = parseOk(
      ['var $speed: Number = 30', 'motorDiff_on(POWER: $speed)'].join('\n'),
      ev3,
    );
    expect(result.declarations).toEqual([
      {
        name: 'speed',
        type: 'Number',
        value: { block: { type: 'math_number', fields: { NUM: 30 } } },
      },
    ]);
    const [drive] = result.blocks;
    expect(drive?.fields?.DIRECTION).toBe('FOREWARD');
    expect(drive?.inputs?.POWER?.block?.type).toBe('variables_get');
  });

  it('puts literals into the default shadows', () => {
    const [drive] = parseOk('motorDiff_on(POWER: 50)', ev3).blocks;
    expect(drive?.inputs?.POWER).toEqual({ shadow: { type: 'math_number', fields: { NUM: 50 } } });
  });

  it('reads images as rows of pixels', () => {
    const [show] = parseOk(
      'display_picture_new(VALUE: image(".#.#.", "#####", "#####", ".###.", "..#.."))',
      calliope,
    ).blocks;
    const image = show?.inputs?.VALUE?.block;
    expect(image?.fields?.P10).toBe('#');
    expect(image?.fields?.P00).toBe('');
    expect(printDslBlocks(workspaceOf(show ? [show] : []).blocks.blocks, calliope).text).toContain(
      'image(".#.#.", "#####", "#####", ".###.", "..#..")',
    );
  });

  it.each([
    ['unknown blocks', 'fly_away()', 'unknown_block', 'Unknown block "fly_away"'],
    ['blocks the robot never offers', 'robot_explode()', 'unknown_block', 'Unknown block'],
    ['unknown parameters', 'motorDiff_on(FOO: 1)', 'unknown_parameter', 'has no FOO'],
    [
      'unknown dropdown values',
      'motorDiff_on(DIRECTION: UP)',
      'invalid_value',
      'DIRECTION takes one of',
    ],
    [
      'values used as statements',
      'logic_negate(BOOL: true)',
      'statement_value_mismatch',
      'is a value',
    ],
    ['undeclared variables', '$x = 1', 'undeclared_variable', '$x is not declared'],
    ['unknown functions', 'call dance()', 'unknown_function', 'Unknown function "dance"'],
    ['function mismatches', 'return_if(true)', 'function_mismatch', 'inside a function'],
    [
      'unlabeled bodies of several',
      'controls_if(IF0: true, IF1: false)\n  motorDiff_stop',
      'structure',
      'Label each body',
    ],
    [
      'type conflicts',
      'var $n: Number = 0\nvar $n: String = ""',
      'type_mismatch',
      'already a variable',
    ],
    [
      'bad indentation',
      'controls_loopForever\n    motorDiff_stop\n  motorDiff_stop',
      'structure',
      'indentation',
    ],
    ['syntax errors', 'motorDiff_on(POWER: )', 'syntax', 'Unexpected ")"'],
  ] as const)('reports %s', (_name, text, kind, message) => {
    const { errors } = parseDsl(text, ev3);
    expect(errors.map((e) => e.kind)).toContain(kind);
    expect(errors.map((e) => e.message).join(' | ')).toContain(message);
  });

  it('accepts the program variables of the options', () => {
    const { errors } = parseDsl('$x = 1', ev3, { variables: [{ name: 'x', type: 'Number' }] });
    expect(errors).toEqual([]);
  });

  it('returns the functions and variables the text defines', () => {
    const text =
      'start\n  var $a: Number = 1\nvar $b: Boolean = true\ndef f($p: Number) -> Number:\n  return $p';
    const { errors, functions, variables } = parseDsl(text, ev3);
    expect(errors).toEqual([]);
    expect(variables).toEqual([
      { name: 'a', type: 'Number' },
      { name: 'b', type: 'Boolean' },
    ]);
    expect(functions).toEqual([
      { name: 'f', params: [{ name: 'p', type: 'Number' }], returnType: 'Number' },
    ]);
  });
});

describe('DSL signatures', () => {
  const manifest = getRequiredPlatformManifest('ev3dev');
  const configuration = manifest.presetConfigurations[0]?.configuration ?? {
    robot: manifest.id,
    components: {},
  };
  const context = dslContext(manifest);
  beforeAll(() => loadLocale('de'));

  it('lists the toolbox blocks with their parameters, defaults and labels by toolbox category', () => {
    const text = printDslSignatures(manifest, configuration, context, { locale: 'de' });
    expect(text).toContain('# Aktion / Fahren [[cat:ACTION/DRIVE]]\n');
    expect(text).toContain(
      'motorDiff_on(DIRECTION: FOREWARD|BACKWARD, POWER: Number = 30)  # "Fahre … Tempo % …"',
    );
    expect(text).toContain(
      'sensor_ultrasonic_get(MODE: DISTANCE|PRESENCE, SENSORPORT: port) -> Number',
    );
    expect(text).toContain('controls_if(IF0: Boolean, IF1: Boolean, …): DO0, DO1…, ELSE');
    expect(text).toContain('display_text(OUT: any = "Hallo", COL: Number = 0, ROW: Number = 0)');
    // Blocks with a syntax of their own are explained by the prompt instead.
    expect(text).not.toMatch(/^(math_arithmetic|variables_set|logic_compare)\b/m);
  });

  it('keeps a category without subcategories when only one would remain', () => {
    const rob3rta = getRequiredPlatformManifest('rob3rta');
    const text = printDslSignatures(
      rob3rta,
      rob3rta.presetConfigurations[0].configuration,
      dslContext(rob3rta),
    );
    expect(text).toContain('[[cat:ACTION]]');
    expect(text).not.toContain('[[cat:ACTION/');
  });

  it("lists the beginner tier's blocks under its categories and marks the expert-only ones", () => {
    const text = printDslSignatures(manifest, configuration, context, {
      locale: 'de',
      tier: 'beginner',
    });
    expect(text).not.toContain(' / ');
    expect(text).toMatch(/^# Aktion \[\[cat:ACTION\]\]\nmotorDiff_on_for\(/m);
    expect(text).toMatch(/^motorDiff_on\(.*# "Fahre … Tempo % …"$/m);
    expect(text).toMatch(/^motorDiff_curve_for\(.*# "[^"]+" \[expert\]$/m);
  });

  it("explains the infrared sensor's beacon values", () => {
    const withInfrared = {
      ...configuration,
      components: {
        ...configuration.components,
        '4': {
          id: '4',
          name: '4',
          componentType: 'INFRARED',
          isBuiltin: false,
          connections: { PORT: '4' },
          properties: {},
        },
      },
    };
    const text = printDslSignatures(manifest, withInfrared, context);
    expect(text).toMatch(/^sensor_infrared_get\(MODE: DISTANCE\|PRESENCE, .*heading in degrees/m);
    expect(text).toContain('a distance of -128 means no beacon on that channel');
    expect(text).toContain('PRESENCE (shown as "seek")');
    const de = printDslSignatures(manifest, withInfrared, context, { locale: 'de' });
    expect(de).toContain('PRESENCE (shown as "Ortung")');
    expect(text).toMatch(
      /^sensor_irremote_get\(MODE: LEFT_UP\|LEFT_DOWN\|RIGHT_UP\|RIGHT_DOWN\|BEACON, SLOT: 1\|2\|3\|4, .*IR remote is pressed/m,
    );
  });

  it('fills in default texts in the locale', () => {
    const [display] = parseDsl('display_text', context, { locale: 'de' }).blocks;
    expect(display?.inputs?.OUT?.shadow?.fields?.TEXT).toBe('Hallo');
  });
});
