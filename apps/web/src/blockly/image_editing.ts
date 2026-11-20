/** Context menu actions on whole matrix images, and turning a predefined image into one. */
import { isPredefinedImageName, predefinedImageGrid } from '@edulab/platforms';
import * as Blockly from 'blockly';
import type { Pixel } from './blocks/feature_blocks.js';
import { normalizePixel, pixelOfBrightness } from './blocks/feature_blocks.js';
import { BRUSH_FIELD } from './image_pixel_field.js';

/** An image's pixels by row from top to bottom. */
export type PixelGrid = Pixel[][];

type ImageAction = (grid: PixelGrid, brush: Pixel) => PixelGrid;

const emptyRow = (grid: PixelGrid): Pixel[] => (grid[0] ?? []).map((): Pixel => '');

/** The actions of the image block's context menu, keyed by their message. */
const IMAGE_ACTIONS = {
  IMAGE_CLEAR: (grid) => grid.map(() => emptyRow(grid)),
  IMAGE_FILL: (grid, brush) => grid.map((row) => row.map(() => brush)),
  IMAGE_INVERT: (grid, brush) => grid.map((row) => row.map((p) => (p === '' ? brush : ''))),
  IMAGE_SHIFT_LEFT: (grid) => grid.map((row) => [...row.slice(1), '']),
  IMAGE_SHIFT_RIGHT: (grid) => grid.map((row) => ['', ...row.slice(0, -1)]),
  IMAGE_SHIFT_UP: (grid) => [...grid.slice(1), emptyRow(grid)],
  IMAGE_SHIFT_DOWN: (grid) => [emptyRow(grid), ...grid.slice(0, -1)],
  IMAGE_MIRROR: (grid) => grid.map((row) => [...row].reverse()),
  IMAGE_FLIP: (grid) => [...grid].reverse(),
} satisfies Record<string, ImageAction>;

export type ImageActionKey = keyof typeof IMAGE_ACTIONS;

const IMAGE_ACTION_KEYS: readonly ImageActionKey[] = [
  'IMAGE_CLEAR',
  'IMAGE_FILL',
  'IMAGE_INVERT',
  'IMAGE_SHIFT_LEFT',
  'IMAGE_SHIFT_RIGHT',
  'IMAGE_SHIFT_UP',
  'IMAGE_SHIFT_DOWN',
  'IMAGE_MIRROR',
  'IMAGE_FLIP',
];

/** The grid after the action; lit pixels it adds get the brush's brightness. */
export function applyImageAction(action: ImageActionKey, grid: PixelGrid, brush: Pixel): PixelGrid {
  return IMAGE_ACTIONS[action](grid, brush);
}

/** The grid of a predefined image, or `undefined` for an unknown name. */
export function predefinedPixelGrid(name: string): PixelGrid | undefined {
  if (!isPredefinedImageName(name)) return undefined;
  return predefinedImageGrid(name).map((row) => row.map(pixelOfBrightness));
}

const pixelName = (column: number, row: number) => `P${column}${row}`;

/** The pixels of an image block, as many rows and columns as it has pixel fields. */
export function readPixelGrid(block: Blockly.Block): PixelGrid {
  const count = (has: (i: number) => boolean) => {
    let n = 0;
    while (has(n)) n++;
    return n;
  };
  const rows = count((row) => block.getField(pixelName(0, row)) !== null);
  const columns = count((column) => block.getField(pixelName(column, 0)) !== null);
  return Array.from({ length: rows }, (_, row) =>
    Array.from({ length: columns }, (_, column) => {
      const value: unknown = block.getFieldValue(pixelName(column, row));
      return typeof value === 'string' ? (normalizePixel(value) ?? '') : '';
    }),
  );
}

/** Sets the pixels of an image block as one undo step; pixels the block doesn't have are left out. */
export function writePixelGrid(block: Blockly.Block, grid: PixelGrid): void {
  runAsOneUndoStep(() => {
    grid.forEach((pixels, row) =>
      pixels.forEach((pixel, column) => {
        if (block.getField(pixelName(column, row)))
          block.setFieldValue(pixel, pixelName(column, row));
      }),
    );
  });
}

/** Applies the action to an image block's pixels with its brush, as one undo step. */
export function runImageAction(block: Blockly.Block, action: ImageActionKey): void {
  // Matrices without brightness have no brush and light pixels fully.
  const value: unknown = block.getFieldValue(BRUSH_FIELD);
  const brush = (typeof value === 'string' && normalizePixel(value)) || '#';
  writePixelGrid(block, applyImageAction(action, readPixelGrid(block), brush));
}

/** Replaces a predefined image block with a matrix image block of the same pixels. */
export function convertToMatrixImage(block: Blockly.BlockSvg): Blockly.BlockSvg | undefined {
  const value: unknown = block.getFieldValue('IMAGE');
  const grid = typeof value === 'string' ? predefinedPixelGrid(value) : undefined;
  if (!grid) return undefined;
  let image: Blockly.BlockSvg | undefined;
  runAsOneUndoStep(() => {
    const target = block.outputConnection.targetConnection;
    const position = block.getRelativeToSurfaceXY();
    image = block.workspace.newBlock('mbedImage_image');
    writePixelGrid(image, grid);
    image.initSvg();
    block.dispose(false);
    if (target && image.outputConnection) target.connect(image.outputConnection);
    else image.moveTo(position);
    image.render();
    image.select();
  });
  return image;
}

function runAsOneUndoStep(change: () => void): void {
  const ownGroup = !Blockly.Events.getGroup();
  if (ownGroup) Blockly.Events.setGroup(true);
  try {
    change();
  } finally {
    if (ownGroup) Blockly.Events.setGroup(false);
  }
}

/** A context menu option with the text of the message key. */
function menuOption(
  key: string,
  block: Blockly.BlockSvg,
  callback: () => void,
): Blockly.ContextMenuRegistry.LegacyContextMenuOption {
  return { text: Blockly.Msg[key] ?? key, enabled: block.isEditable(), callback };
}

/** Registers the extensions that add the image actions to the blocks' context menus. */
export function registerImageEditing(): void {
  if (!Blockly.Extensions.isRegistered('edu_image_editing')) {
    Blockly.Extensions.register('edu_image_editing', function (this: Blockly.Block) {
      if (!(this instanceof Blockly.BlockSvg)) return;
      this.customContextMenu = function (this: Blockly.BlockSvg, options) {
        if (this.isInFlyout) return;
        for (const action of IMAGE_ACTION_KEYS) {
          options.push(menuOption(action, this, () => runImageAction(this, action)));
        }
      };
    });
  }
  if (!Blockly.Extensions.isRegistered('edu_predefined_image_editing')) {
    Blockly.Extensions.register('edu_predefined_image_editing', function (this: Blockly.Block) {
      if (!(this instanceof Blockly.BlockSvg)) return;
      this.customContextMenu = function (this: Blockly.BlockSvg, options) {
        if (this.isInFlyout) return;
        options.push(menuOption('IMAGE_EDIT_AS_MATRIX', this, () => convertToMatrixImage(this)));
      };
    });
  }
}
