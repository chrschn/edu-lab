// @vitest-environment jsdom
import { getRequiredPlatformManifest } from '@edulab/platforms';
import type { RobotPluginManifest } from '@edulab/protocol';
import * as Blockly from 'blockly';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { PixelGrid } from '../blockly/image_editing.js';
import {
  applyImageAction,
  convertToMatrixImage,
  predefinedPixelGrid,
  readPixelGrid,
} from '../blockly/image_editing.js';
import { normalizePixel } from '@edulab/blocks';
import { BRUSH_FIELD } from '../blockly/image_pixel_field.js';
import { registerNepoBlocks } from '../blockly/nepo_blocks.js';
import { setBlocklyRobotSource } from '../blockly/robot_features.js';

let ws: Blockly.WorkspaceSvg | undefined;

/** Lets Blockly fire its queued events, which fills the undo stack; it waits for a frame in jsdom. */
const flushEvents = () =>
  new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));

function renderedWorkspace(): Blockly.WorkspaceSvg {
  const div = document.createElement('div');
  document.body.append(div);
  ws = Blockly.inject(div, {});
  return ws;
}

/** A grid from rows such as `'#.5..'`, where `.` is an off pixel. */
function grid(...rows: string[]): PixelGrid {
  return rows.map((row) => [...row].map((p) => normalizePixel(p === '.' ? '' : p) ?? ''));
}

const ARROW = grid('..#..', '.#...', '#####', '.#...', '..#..');

describe('matrix image editing', () => {
  beforeAll(() => {
    registerNepoBlocks();
    // jsdom has no canvas, which Blockly measures texts with.
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
      value: () => ({ font: '', measureText: () => ({ width: 10 }) }),
    });
  });
  afterEach(() => {
    ws?.dispose();
    ws = undefined;
    setBlocklyRobotSource(() => undefined);
  });

  it('paints a pixel with the brush, and switches it off if it has its brightness', () => {
    setBlocklyRobotSource(() => getRequiredPlatformManifest('spikePybricks'));
    const image = Blockly.serialization.blocks.append(
      { type: 'mbedImage_image', fields: { P21: '5' } },
      new Blockly.Workspace(),
    );
    const pixel = image.getField('P21');
    pixel?.showEditor();
    expect(pixel?.getValue()).toBe('#');
    pixel?.showEditor();
    expect(pixel?.getValue()).toBe('');

    image.getField(BRUSH_FIELD)?.showEditor();
    expect(image.getFieldValue(BRUSH_FIELD)).toBe('7');
    pixel?.showEditor();
    expect(pixel?.getValue()).toBe('7');
  });

  it('steps the brush from full to a quarter and back, without saving it', () => {
    setBlocklyRobotSource(() => getRequiredPlatformManifest('spikePybricks'));
    const image = Blockly.serialization.blocks.append(
      { type: 'mbedImage_image' },
      new Blockly.Workspace(),
    );
    const brush = image.getField(BRUSH_FIELD);
    const levels = [0, 1, 2, 3].map(() => {
      brush?.showEditor();
      const value: unknown = brush?.getValue();
      return value;
    });
    expect(levels).toEqual(['7', '5', '2', '#']);
    expect(Blockly.serialization.blocks.save(image)?.['fields']).not.toHaveProperty(BRUSH_FIELD);
  });

  it('has a toolbar slot in each row: the brush, the buttons, then empty slots', () => {
    const toolbar = (robot: RobotPluginManifest) => {
      setBlocklyRobotSource(() => robot);
      const image = new Blockly.Workspace().newBlock('mbedImage_image');
      return image.inputList
        .filter((input) => input.fieldRow.length > 0)
        .map((input) => input.fieldRow.at(-1)?.constructor.name);
    };
    const buttons = Array<string>(4).fill('FieldImageAction');
    expect(toolbar(getRequiredPlatformManifest('spikePybricks'))).toEqual([
      'FieldImageBrush',
      ...buttons,
    ]);
    // The mBot's 16 × 8 matrix: on/off pixels, so no brush, and gaps below the buttons.
    expect(toolbar(getRequiredPlatformManifest('mbot'))).toEqual([
      ...buttons,
      ...Array<string>(4).fill('FieldImageToolbarGap'),
    ]);
  });

  it('applies a toolbar button to the image as one undo step, without saving the toolbar', async () => {
    setBlocklyRobotSource(() => getRequiredPlatformManifest('spikePybricks'));
    const workspace = new Blockly.Workspace();
    const image = Blockly.serialization.blocks.append(
      { type: 'mbedImage_image', fields: { P00: '#', P44: '5' } },
      workspace,
    );
    const clear = image.inputList[1]?.fieldRow.at(-1);
    Blockly.Msg['IMAGE_CLEAR'] = 'Clear image';
    expect(clear?.getTooltip()).toBe('Clear image');
    await flushEvents();
    workspace.clearUndo();
    clear?.showEditor();
    expect(
      readPixelGrid(image)
        .flat()
        .every((pixel) => pixel === ''),
    ).toBe(true);
    await flushEvents();
    workspace.undo(false);
    await flushEvents();
    expect(image.getFieldValue('P00')).toBe('#');
    expect(image.getFieldValue('P44')).toBe('5');
    const saved = Object.keys(Blockly.serialization.blocks.save(image)?.['fields'] ?? {});
    expect(saved.every((name) => /^P[0-9a-f]{2}$/.test(name))).toBe(true);
  });

  it('shifts, mirrors, flips, inverts, fills and clears the whole image', () => {
    expect(applyImageAction('IMAGE_SHIFT_LEFT', ARROW, '#')).toEqual(
      grid('.#...', '#....', '####.', '#....', '.#...'),
    );
    expect(applyImageAction('IMAGE_SHIFT_DOWN', ARROW, '#')).toEqual(
      grid('.....', '..#..', '.#...', '#####', '.#...'),
    );
    expect(applyImageAction('IMAGE_MIRROR', ARROW, '#')).toEqual(
      grid('..#..', '...#.', '#####', '...#.', '..#..'),
    );
    expect(
      applyImageAction('IMAGE_FLIP', grid('#....', '.....', '.....', '.....', '....5'), '#'),
    ).toEqual(grid('....5', '.....', '.....', '.....', '#....'));
    expect(applyImageAction('IMAGE_INVERT', ARROW, '5')[0]).toEqual(grid('55.55')[0]);
    expect(applyImageAction('IMAGE_FILL', ARROW, '2')[4]).toEqual(grid('22222')[0]);
    expect(applyImageAction('IMAGE_CLEAR', ARROW, '#')).toEqual(
      grid('.....', '.....', '.....', '.....', '.....'),
    );
  });

  it('replaces a predefined image with a matrix image of the same pixels, in place', () => {
    const workspace = renderedWorkspace();
    const show = workspace.newBlock('robActions_display_picture_new');
    const heart = workspace.newBlock('mbedImage_get_image');
    heart.setFieldValue('HEART', 'IMAGE');
    show.getInput('VALUE')?.connection?.connect(heart.outputConnection);

    const image = convertToMatrixImage(heart);

    expect(heart.isDisposed()).toBe(true);
    expect(show.getInputTargetBlock('VALUE')).toBe(image);
    expect(image && readPixelGrid(image)).toEqual(predefinedPixelGrid('HEART'));
    expect(predefinedPixelGrid('HEART')?.[0]).toEqual(grid('.#.#.')[0]);
  });

  it('offers the predefined images as previews of their pixels, named by their titles', () => {
    Blockly.Msg['IMAGE_HEART'] = 'Heart';
    const heart = new Blockly.Workspace().newBlock('mbedImage_get_image');
    heart.setFieldValue('HEART', 'IMAGE');
    const field = heart.getField('IMAGE');
    expect(field?.getText()).toBe('Heart');
    const [label] = field instanceof Blockly.FieldDropdown ? (field.getOptions()[0] ?? []) : [];
    const preview = typeof label === 'object' ? decodeURIComponent(label.src) : '';
    // A square for each lit pixel only.
    const lit = predefinedPixelGrid('HEART')
      ?.flat()
      .filter((pixel) => pixel !== '').length;
    expect(preview.match(/<rect /g)?.length).toBe(lit);
    expect(preview.match(/color-mix/g)?.length).toBe(lit);
  });

  it('draws the off pixels of a shadow image in the pale colour of shadows', () => {
    const workspace = renderedWorkspace();
    const list = Blockly.serialization.blocks.append(
      {
        type: 'robLists_create_with',
        fields: { LIST_TYPE: 'IMAGE' },
        inputs: {
          ADD0: { shadow: { type: 'mbedImage_image' } },
          ADD1: { block: { type: 'mbedImage_image' } },
        },
      },
      workspace,
    );
    const pixelColours = (input: string) => {
      const image = list.getInputTargetBlock(input);
      if (!(image instanceof Blockly.BlockSvg)) throw new Error(`No image in ${input}`);
      const square = image.getSvgRoot().querySelector<SVGRectElement>('rect.edu-image-pixel');
      return {
        off: square?.style.getPropertyValue('--edu-image-pixel-off'),
        pale: image.style.colourSecondary,
      };
    };
    const shadow = pixelColours('ADD0');
    expect(shadow.off).toBe(shadow.pale);
    // Real images keep the token's colour.
    expect(pixelColours('ADD1').off).toBe('');
  });

  it('draws pixels as squares, lit or off', () => {
    const workspace = renderedWorkspace();
    const image = workspace.newBlock('mbedImage_image');
    image.setFieldValue('#', 'P00');
    image.initSvg();
    image.render();
    const pixels = image.getSvgRoot().querySelectorAll('rect.edu-image-pixel');
    expect(pixels).toHaveLength(25);
    expect(image.getSvgRoot().querySelectorAll('rect.edu-image-pixel.lit')).toHaveLength(1);
    expect(image.getSvgRoot().querySelector('input')).toBeNull();
    // Blockly paints the `rect` children of editable fields white, which would hide the pixels.
    expect(image.getSvgRoot().querySelectorAll('.blocklyEditableText > rect')).toHaveLength(0);
  });

  it('draws pixels at their brightness level, whatever the robot', () => {
    setBlocklyRobotSource(() => getRequiredPlatformManifest('spikePybricks'));
    const image = renderedWorkspace().newBlock('mbedImage_image');
    image.setFieldValue('#', 'P00');
    image.setFieldValue('3', 'P10');
    image.initSvg();
    image.render();
    const levels = [...image.getSvgRoot().querySelectorAll<SVGRectElement>('rect.edu-image-pixel')]
      .slice(0, 3)
      .map((rect) => Number(rect.style.getPropertyValue('--edu-pixel-level')));
    expect(levels).toEqual([1, 1 / 3, 0]);
  });

  it('has a brightness brush only on dimmable matrices', () => {
    const spike = getRequiredPlatformManifest('spikePybricks');
    const matrix = spike.robotView?.matrix;
    const onOff: RobotPluginManifest = {
      ...spike,
      robotView: spike.robotView &&
        matrix && { ...spike.robotView, matrix: { ...matrix, dimmable: false } },
    };
    const robots: Array<[RobotPluginManifest, boolean]> = [
      [spike, true],
      [getRequiredPlatformManifest('calliope2017'), true],
      [getRequiredPlatformManifest('microbit'), true],
      [onOff, false],
      [getRequiredPlatformManifest('mbot'), false],
    ];
    for (const [robot, hasBrush] of robots) {
      setBlocklyRobotSource(() => robot);
      const image = new Blockly.Workspace().newBlock('mbedImage_image');
      expect(image.getField(BRUSH_FIELD) !== null, robot.id).toBe(hasBrush);
    }
  });

  it('paints full pixels without a brush', () => {
    setBlocklyRobotSource(() => getRequiredPlatformManifest('mbot'));
    const image = Blockly.serialization.blocks.append(
      { type: 'mbedImage_image', fields: { P00: '5' } },
      new Blockly.Workspace(),
    );
    image.getField('P00')?.showEditor();
    expect(image.getFieldValue('P00')).toBe('#');
  });

  it('has as many pixels as the robot matrix', () => {
    const spike = getRequiredPlatformManifest('spikePybricks');
    const matrix = spike.robotView?.matrix;
    const wide: RobotPluginManifest = {
      ...spike,
      robotView: spike.robotView &&
        matrix && {
          ...spike.robotView,
          matrix: { ...matrix, rows: 3, columns: 4 },
        },
    };
    setBlocklyRobotSource(() => wide);
    const image = Blockly.serialization.blocks.append(
      { type: 'mbedImage_image', fields: { P30: '#' } },
      new Blockly.Workspace(),
    );
    expect(image.getField('P32')).not.toBeNull();
    expect(image.getField('P40')).toBeNull();
    expect(image.getField('P03')).toBeNull();
    expect(applyImageAction('IMAGE_SHIFT_DOWN', readPixelGrid(image), '#')).toEqual(
      grid('....', '...#', '....'),
    );
  });
});
