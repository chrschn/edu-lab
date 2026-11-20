/** The pixels of a matrix image, drawn as rounded squares. */
import * as Blockly from 'blockly';
import type { Pixel } from './blocks/feature_blocks.js';
import { normalizePixel } from './blocks/feature_blocks.js';
import './image_pixel_field.css';

/** The side of a pixel in workspace units. */
export const PIXEL_SIZE = 14;
const PIXEL_RADIUS = 3;

/** The brightest pixel. */
export const BRIGHTEST: Pixel = '#';
const MAX_BRIGHTNESS = 9;

/** The brush's brightnesses, from full to a quarter, in the order a click steps through them. */
export const BRUSH_PIXELS: readonly Pixel[] = ['#', '7', '5', '2'];

/** The name of the brush field of the image block. */
export const BRUSH_FIELD = 'BRUSH';

/** The brightness of a pixel from 0 (off) to 1 (brightest). */
export function pixelLevel(pixel: Pixel): number {
  return pixel === BRIGHTEST ? 1 : Number(pixel) / MAX_BRIGHTNESS;
}

/** Shows a pixel's brightness on a square; the CSS mixes the off and on colors by it. */
export function showPixelLevel(square: SVGElement | null, pixel: Pixel): void {
  square?.classList.toggle('lit', pixel !== '');
  square?.style.setProperty('--edu-pixel-level', String(pixelLevel(pixel)));
}

interface FieldPixelFromJsonConfig extends Blockly.FieldConfig {
  value?: string;
}

/** A pixel field: off (`''`), a brightness from 1 to 8, or `#` (brightest). */
export class FieldPixel extends Blockly.Field<Pixel> {
  override SERIALIZABLE = true;
  override CURSOR = 'pointer';
  private square: SVGRectElement | null = null;

  constructor(value?: string) {
    super(normalizePixel(value ?? '') ?? '');
  }

  static override fromJson(options: FieldPixelFromJsonConfig): FieldPixel {
    return new FieldPixel(options.value);
  }

  protected override initView(): void {
    // A group of its own keeps Blockly's fill for the `rect` children of fields off the square.
    const group = Blockly.utils.dom.createSvgElement(Blockly.utils.Svg.G, {}, this.fieldGroup_);
    this.square = Blockly.utils.dom.createSvgElement(
      Blockly.utils.Svg.RECT,
      {
        class: 'edu-image-pixel',
        width: PIXEL_SIZE,
        height: PIXEL_SIZE,
        rx: PIXEL_RADIUS,
        ry: PIXEL_RADIUS,
      },
      group,
    );
  }

  protected override render_(): void {
    this.size_ = new Blockly.utils.Size(PIXEL_SIZE, PIXEL_SIZE);
    showPixelLevel(this.square, this.getValue() ?? '');
    // In a shadow, off pixels take the shadow's pale colour, so it reads as one.
    const block = this.getSourceBlock();
    const shadowColour =
      block instanceof Blockly.BlockSvg && block.isShadow() ? block.style.colourSecondary : '';
    if (shadowColour) this.square?.style.setProperty('--edu-image-pixel-off', shadowColour);
    else this.square?.style.removeProperty('--edu-image-pixel-off');
  }

  protected override doClassValidation_(newValue?: unknown): Pixel | null {
    return typeof newValue === 'string' ? normalizePixel(newValue) : null;
  }

  protected override getText_(): string {
    return this.getValue() || '0';
  }

  /** Paints the pixel with the block's brush, or switches it off if it already has its brightness. */
  protected override showEditor_(): void {
    const brush: unknown = this.getSourceBlock()?.getField(BRUSH_FIELD)?.getValue();
    const paint = typeof brush === 'string' ? (normalizePixel(brush) ?? BRIGHTEST) : BRIGHTEST;
    this.setValue(this.getValue() === paint ? '' : paint);
  }
}
