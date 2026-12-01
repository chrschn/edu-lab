import { getRequiredPlatformManifest } from '@edulab/platforms';
import type { RobotId } from '@edulab/protocol';
import { C } from '@edulab/protocol';
import { describe, expect, it } from 'vitest';
import type {
  BlocklyBlockState,
  ImageShiftDirection,
  NepoExpr,
  NepoProgram,
  NepoStmt,
} from '../index.js';
import {
  generateCppSource,
  generatePythonSource,
  generateStackMachineBytecode,
  migrateLegacyXml,
  parseBlocklyWorkspaceToAst,
  parseExprBlock,
  supportsNode,
  validateProgramAgainstConfiguration,
} from '../index.js';

const meta = (blockId: string) => ({ blockId, blockType: 'test' });
const num = (value: number): NepoExpr => ({ kind: 'NumConst', meta: meta('n'), value });
const random: NepoExpr = { kind: 'MathRandomFloatExpr', meta: meta('r') };
const image: NepoExpr = {
  kind: 'ImageConst',
  meta: meta('image'),
  grid: [
    [0, 0, 0, 0, 0],
    [0, 9, 0, 0, 0],
    [0, 0, 5, 0, 0],
    [0, 0, 0, 9, 0],
    [0, 0, 0, 0, 0],
  ],
};
const invert = (inverted: NepoExpr): NepoExpr => ({
  kind: 'ImageInvertExpr',
  meta: meta('invert'),
  image: inverted,
});
const shift = (direction: ImageShiftDirection, count: NepoExpr): NepoExpr => ({
  kind: 'ImageShiftExpr',
  meta: meta('shift'),
  direction,
  image,
  count,
});

/** A program that shows the images. */
const program = (robot: RobotId, images: NepoExpr[]): NepoProgram => ({
  robot,
  startMeta: meta('start'),
  globalVariables: [],
  methods: [],
  mainStatements: images.map(
    (shown): NepoStmt => ({
      kind: 'DisplayImageActionStmt',
      meta: meta('show'),
      mode: 'IMAGE',
      image: shown,
    }),
  ),
});

const python = (robot: RobotId, images: NepoExpr[]) =>
  generatePythonSource(
    program(robot, images),
    { robot, components: {} },
    getRequiredPlatformManifest(robot).codegen,
    { matrix: getRequiredPlatformManifest(robot).robotView?.matrix },
  );

const cpp = (images: NepoExpr[]) =>
  generateCppSource(
    program('calliope2017', images),
    { robot: 'calliope2017', components: {} },
    getRequiredPlatformManifest('calliope2017').codegen,
    { matrix: getRequiredPlatformManifest('calliope2017').robotView?.matrix },
  );

const imageBlock: BlocklyBlockState = { type: 'mbedImage_image', id: 'i', fields: { P11: '#' } };

describe('image blocks', () => {
  it('are the legacy blocks', () => {
    expect(
      parseExprBlock({ type: 'mbedImage_invert', id: 'b', inputs: { VAR: { block: imageBlock } } }),
    ).toMatchObject({ kind: 'ImageInvertExpr', image: { kind: 'ImageConst' } });
    expect(
      parseExprBlock({
        type: 'mbedImage_shift',
        id: 'b',
        fields: { OP: 'LEFT' },
        inputs: {
          A: { block: imageBlock },
          B: { block: { type: 'math_number', id: 'n', fields: { NUM: 2 } } },
        },
      }),
    ).toMatchObject({
      kind: 'ImageShiftExpr',
      direction: 'LEFT',
      image: { kind: 'ImageConst' },
      count: { value: 2 },
    });
  });

  it('take their size from their pixels, also with two-digit columns', () => {
    const image = (fields: Record<string, string>) =>
      parseExprBlock({ type: 'mbedImage_image', id: 'i', fields });
    expect(image({ P00: '', P10: '#', P01: '3', P11: '' })).toMatchObject({
      grid: [
        [0, 9],
        [3, 0],
      ],
    });
    // Column 15 of row 0 and column 1 of row 7, as on the mBot's 16 × 8 matrix.
    const wide = image({ P150: '#', P17: '#' });
    expect(wide).toMatchObject({ kind: 'ImageConst' });
    if (wide.kind !== 'ImageConst') return;
    expect(wide.grid).toHaveLength(8);
    expect(wide.grid[0]).toHaveLength(16);
    expect([wide.grid[0][15], wide.grid[7][1], wide.grid[0][0]]).toEqual([9, 9, 0]);
  });

  it('are kept from legacy Calliope programs', () => {
    const shifted =
      '<block type="mbedImage_shift" id="s"><field name="OP">RIGHT</field><value name="A"><block type="mbedImage_get_image" id="i"><field name="IMAGE">HEART</field></block></value><value name="B"><block type="math_number" id="n"><field name="NUM">3</field></block></value></block>';
    const xml = `<export xmlns="http://de.fhg.iais.roberta.blockly"><program><block_set robottype="calliope" xmlversion="3.1"><instance x="0" y="0"><block type="robControls_start" id="start"></block><block type="mbedActions_display_image" id="d"><field name="TYPE">IMAGE</field><value name="VALUE"><block type="mbedImage_invert" id="inv"><value name="VAR">${shifted}</value></block></value></block></instance></block_set></program></export>`;
    const { programWorkspace } = migrateLegacyXml(xml, 'calliope2017');
    expect(parseBlocklyWorkspaceToAst(programWorkspace).mainStatements).toMatchObject([
      {
        kind: 'DisplayImageActionStmt',
        image: {
          kind: 'ImageInvertExpr',
          image: {
            kind: 'ImageShiftExpr',
            direction: 'RIGHT',
            image: { predefinedName: 'HEART' },
            count: { value: 3 },
          },
        },
      },
    ]);
  });

  it('generate the legacy C++ for the Calliope, images row by row and in greyscale', () => {
    const literal =
      'MicroBitImage("0,0,0,0,0\\n0,255,0,0,0\\n0,0,141,0,0\\n0,0,0,255,0\\n0,0,0,0,0\\n")';
    const code = cpp([image, invert(image), shift('UP', num(1))]);
    expect(code).toContain(
      [
        `    _uBit.display.print(${literal});`,
        `    _uBit.display.print(${literal}.invert());`,
        `    _uBit.display.print(${literal}.shiftImageUp(1));`,
      ].join('\n'),
    );
    expect(code).toContain('_uBit.display.setDisplayMode(DISPLAY_MODE_GREYSCALE);');
    expect(code).not.toContain('inline');
  });

  it('shift by any number in C++, whose runtime ignores negative ones', () => {
    const code = cpp([shift('LEFT', random), shift('LEFT', num(-1))]);
    expect(code.match(/print\(_shiftImageLeft\(MicroBitImage\(".*"\), /g)).toHaveLength(2);
    expect(code.match(/inline MicroBitImage _shiftImageLeft/g)).toHaveLength(1);
    expect(code).toContain('return n < 0 ? image.shiftImageRight(-n) : image.shiftImageLeft(n);');
  });

  it('generate the legacy MicroPython for the Calliope mini V3 and the micro:bit', () => {
    const literal = 'Image("00000:09000:00500:00090:00000")';
    for (const robot of ['calliopev3', 'microbit', 'microbitv2'] as const) {
      const code = python(robot, [invert(image), shift('UP', num(1)), shift('DOWN', num(1.5))]);
      expect(code, robot).toContain(
        [
          `display.show(${literal}.invert())`,
          `display.show(${literal}.shift_up(1))`,
          `display.show(${literal}.shift_down(_shiftCount(1.5)))`,
        ].join('\n'),
      );
      expect(code).toContain('return math.floor(min(max(count, -5), 5) + 0.5)');
    }
    expect(python('microbit', [shift('UP', num(1))])).not.toContain('_shiftCount');
  });

  it('generate helpers for the firmwares of the SPIKE hub', () => {
    const spike = python('spike', [invert(image), shift('RIGHT', num(2))]);
    const literal = `[${[0, 0, 0, 0, 0, 0, 100, 0, 0, 0, 0, 0, 56, 0, 0, 0, 0, 0, 100, 0, 0, 0, 0, 0, 0].join(', ')}]`;
    expect(spike).toContain(`light_matrix.show(invert_image(${literal}))`);
    expect(spike).toContain(`light_matrix.show(shift_image(${literal}, 'right', 2))`);
    expect(spike).toContain('def invert_image(image):');
    expect(spike).toContain('def shift_image(image, direction, count):');

    const pybricks = python('spikePybricks', [invert(image), shift('RIGHT', num(2))]);
    expect(pybricks).toMatch(/hub\.display\.icon\(invert_image\(Matrix\(\[.*\]\)\)\)/);
    expect(pybricks).toMatch(/hub\.display\.icon\(shift_image\(Matrix\(\[.*\]\), 'right', 2\)\)/);
    expect(pybricks).toContain('def invert_image(image):');
    expect(pybricks).toContain('def shift_image(image, direction, count):');
  });

  it('are supported on the robots with an LED matrix', () => {
    const supports = (robot: RobotId) => {
      const { targetLanguage, codegen } = getRequiredPlatformManifest(robot);
      return [invert(image), shift('UP', num(1))].map((node) =>
        supportsNode(targetLanguage, node, codegen),
      );
    };
    for (const robot of [
      'calliope2017',
      'calliopev3',
      'microbit',
      'spike',
      'spikePybricks',
    ] as const) {
      expect(supports(robot), robot).toEqual([true, true]);
    }
    for (const robot of ['ev3dev', 'uno', 'ev3lejosv1', 'thymio'] as const) {
      expect(supports(robot), robot).toEqual([false, false]);
    }
  });

  it('take an image and a number', () => {
    const errors = (shown: NepoExpr) =>
      validateProgramAgainstConfiguration(
        program('calliope2017', [shown]),
        { robot: 'calliope2017', components: {} },
        getRequiredPlatformManifest('calliope2017'),
      )
        .diagnostics.filter((d) => d.severity === 'error')
        .map((d) => d.blockId);
    expect(errors(invert(shift('UP', num(1))))).toEqual([]);
    expect(errors(shift('UP', image))).toEqual(['image']);
    expect(errors(invert(num(1)))).toEqual(['n']);
  });

  it('compile to the stack machine, the image before the number', () => {
    const { ops } = generateStackMachineBytecode(
      program('calliope2017', [invert(shift('LEFT', num(2)))]),
    );
    const start = ops.findIndex((op) => op[C.EXPR] === C.IMAGE_CONST);
    expect(ops.slice(start, start + 5)).toMatchObject([
      { [C.EXPR]: C.IMAGE_CONST },
      { [C.EXPR]: C.NUM_CONST, [C.VALUE]: 2 },
      { opc: C.IMAGE_SHIFT_ACTION, [C.DIRECTION]: 'left' },
      { opc: C.IMAGE_INVERT_ACTION },
      { opc: C.SHOW_IMAGE_ACTION },
    ]);
  });
});
