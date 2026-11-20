/** A dropdown of the predefined images that shows each as a small preview of its pixels. */
import { PREDEFINED_IMAGE_NAMES, predefinedImageGrid } from '@edulab/platforms';
import type { PredefinedImageName } from '@edulab/platforms';
import * as Blockly from 'blockly';
import './predefined_image_field.css';

/** The side of a preview in workspace units. */
const PREVIEW_SIZE = 22;
// The preview's own units: 5-unit steps with 4-unit pixels, inside a half-unit margin.
const CELL_STEP = 5;
const CELL_SIZE = 4;
const MAX_BRIGHTNESS = 9;

/** The value of a CSS custom property of the document. */
function cssToken(name: string): string {
  // Without a document or the stylesheet (in tests), the preview falls back to the text colour.
  if (typeof document === 'undefined') return 'currentColor';
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || 'currentColor';
}

/** A preview of an image as an SVG data URL: its lit pixels, colored as in the matrix image block. */
export function imagePreviewSrc(grid: number[][]): string {
  // Images are rendered apart from the page, so they get the colors, not the tokens.
  const on = cssToken('--edu-image-pixel-on');
  const ring = cssToken('--edu-image-pixel-ring');
  // Off pixels are left out, so the picture stands alone on the dropdown's background.
  const cells = grid.flatMap((row, y) =>
    row.flatMap((brightness, x) => {
      if (brightness === 0) return [];
      const fill = `color-mix(in srgb, ${on} ${(100 * brightness) / MAX_BRIGHTNESS}%, ${ring})`;
      const position = `x="${0.5 + x * CELL_STEP}" y="${0.5 + y * CELL_STEP}"`;
      return [
        `<rect ${position} width="${CELL_SIZE}" height="${CELL_SIZE}" rx="1" style="fill:${fill}"/>`,
      ];
    }),
  );
  const side = grid.length * CELL_STEP;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${side} ${side}">${cells.join('')}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

/** The dropdown option of a predefined image: its preview, named by its translated title. */
function previewOption(name: PredefinedImageName): Blockly.MenuOption {
  const preview: Exclude<Blockly.MenuOption[0], string> = {
    src: imagePreviewSrc(predefinedImageGrid(name)),
    alt: `%{BKY_IMAGE_${name}}`,
    width: PREVIEW_SIZE,
    height: PREVIEW_SIZE,
  };
  return [preview, name];
}

/** The predefined image of a block, picked from a grid of previews. */
export class FieldPredefinedImage extends Blockly.FieldDropdown {
  constructor() {
    super(PREDEFINED_IMAGE_NAMES.map(previewOption));
  }

  static override fromJson(_options: Blockly.FieldDropdownFromJsonConfig): FieldPredefinedImage {
    return new FieldPredefinedImage();
  }

  /** The image's title, e.g. for screen readers and the field's tooltip. */
  protected override getText_(): string | null {
    const option = this.getOptions(false).find(([, value]) => value === this.getValue());
    const label = option?.[0];
    return typeof label === 'object' ? label.alt : (label ?? null);
  }

  protected override showEditor_(e?: MouseEvent): void {
    super.showEditor_(e);
    const menu = this.menu_?.getElement();
    if (!menu) return;
    menu.classList.add('edu-image-menu');
    // Hovering a preview shows the image's title.
    for (const preview of menu.querySelectorAll('img')) preview.title = preview.alt;
    // The grid changes the menu's size, which Blockly has already positioned.
    Blockly.DropDownDiv.repositionForWindowResize();
  }
}
