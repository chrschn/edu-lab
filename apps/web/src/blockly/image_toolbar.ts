/** The image block's vertical toolbar: one slot per pixel row, with the brush, a button or nothing. */
import * as Blockly from 'blockly';
import { createIconSvg } from '../icons/icons.js';
import type { IconName } from '../icons/icons.js';
import type { ImageToolbarPosition, Pixel } from './blocks/feature_blocks.js';
import { normalizePixel } from './blocks/feature_blocks.js';
import type { ImageActionKey } from './image_editing.js';
import { runImageAction } from './image_editing.js';
import { BRIGHTEST, BRUSH_PIXELS, PIXEL_SIZE, showPixelLevel } from './image_pixel_field.js';
import './image_toolbar.css';

/** The width of a slot in workspace units; it is as high as a pixel. */
const SLOT_WIDTH = 18;
// The bar reaches past its slots, sideways and across the gaps between rows (11 units in geras),
// but its ends stay inside the block's padding (5 units).
const BAR_OVERHANG_X = 3;
const BAR_OVERHANG_Y = 6;
const BAR_END_OVERHANG_Y = 4;
const BAR_RADIUS = 4;
const BUTTON_RADIUS = 3;
const SWATCH_SIZE = 10;

/** The icons of the toolbar's buttons. */
const ACTION_ICONS: Partial<Record<ImageActionKey, IconName>> = {
  IMAGE_CLEAR: 'imageClear',
  IMAGE_INVERT: 'imageInvert',
  IMAGE_MIRROR: 'imageMirror',
  IMAGE_FLIP: 'imageFlip',
};

interface ToolbarSlotConfig extends Blockly.FieldConfig {
  position?: ImageToolbarPosition;
}

interface ToolbarActionConfig extends ToolbarSlotConfig {
  action?: ImageActionKey;
}

/** A slot of the toolbar, which draws its part of the bar; not part of the image. */
abstract class ToolbarSlot<T> extends Blockly.Field<T> {
  override SERIALIZABLE = false;

  constructor(
    value: T,
    private readonly position: ImageToolbarPosition = 'only',
  ) {
    super(value);
  }

  /** Blockly saves editable fields even if they aren't serializable. */
  override isSerializable(): boolean {
    return false;
  }

  protected override initView(): void {
    // A group of its own keeps Blockly's fill for the `rect` children of fields off the shapes.
    const group = Blockly.utils.dom.createSvgElement(Blockly.utils.Svg.G, {}, this.fieldGroup_);
    // Each part reaches into the gaps to its neighbours; the ends reach further to round them off.
    const first = this.position === 'first' || this.position === 'only';
    const last = this.position === 'last' || this.position === 'only';
    const top = first ? -BAR_END_OVERHANG_Y : -BAR_OVERHANG_Y - BAR_RADIUS;
    const bottom = PIXEL_SIZE + (last ? BAR_END_OVERHANG_Y : BAR_OVERHANG_Y + BAR_RADIUS);
    Blockly.utils.dom.createSvgElement(
      Blockly.utils.Svg.RECT,
      {
        class: 'edu-image-toolbar',
        x: -BAR_OVERHANG_X,
        y: top,
        width: SLOT_WIDTH + 2 * BAR_OVERHANG_X,
        height: bottom - top,
        rx: BAR_RADIUS,
        ry: BAR_RADIUS,
      },
      group,
    );
    this.drawContent(group);
  }

  protected override render_(): void {
    this.size_ = new Blockly.utils.Size(SLOT_WIDTH, PIXEL_SIZE);
  }

  /** Draws what the slot shows on the bar. */
  protected abstract drawContent(group: SVGGElement): void;

  /** Draws the button face, which lights up on hover. */
  protected drawButton(group: SVGGElement): void {
    group.classList.add('edu-image-tool');
    Blockly.utils.dom.createSvgElement(
      Blockly.utils.Svg.RECT,
      {
        class: 'edu-image-tool-face',
        x: 0,
        y: -1,
        width: SLOT_WIDTH,
        height: PIXEL_SIZE + 2,
        rx: BUTTON_RADIUS,
        ry: BUTTON_RADIUS,
      },
      group,
    );
  }
}

/** An empty slot, in rows below the buttons; a click does nothing. */
export class FieldImageToolbarGap extends ToolbarSlot<string> {
  // Editable, since the renderer pads other fields differently, which would offset the bar.
  constructor(position?: ImageToolbarPosition) {
    super('', position);
  }

  static override fromJson(options: ToolbarSlotConfig): FieldImageToolbarGap {
    return new FieldImageToolbarGap(options.position);
  }

  protected drawContent(_group: SVGGElement): void {}

  protected override showEditor_(): void {}
}

/** The brightness the pixels of its block are painted with; a click steps to the next one. */
export class FieldImageBrush extends ToolbarSlot<Pixel> {
  override CURSOR = 'pointer';
  private swatch: SVGRectElement | null = null;

  constructor(position?: ImageToolbarPosition) {
    super(BRIGHTEST, position);
    // Looked up when shown, so it follows the current language.
    this.setTooltip(() => Blockly.Msg['IMAGE_BRUSH_TOOLTIP'] ?? '');
  }

  static override fromJson(options: ToolbarSlotConfig): FieldImageBrush {
    return new FieldImageBrush(options.position);
  }

  protected drawContent(group: SVGGElement): void {
    this.drawButton(group);
    this.swatch = Blockly.utils.dom.createSvgElement(
      Blockly.utils.Svg.RECT,
      {
        class: 'edu-image-brush',
        x: (SLOT_WIDTH - SWATCH_SIZE) / 2,
        y: (PIXEL_SIZE - SWATCH_SIZE) / 2,
        width: SWATCH_SIZE,
        height: SWATCH_SIZE,
        rx: 2,
        ry: 2,
      },
      group,
    );
  }

  protected override render_(): void {
    super.render_();
    showPixelLevel(this.swatch, this.getValue() ?? BRIGHTEST);
  }

  protected override doClassValidation_(newValue?: unknown): Pixel | null {
    return typeof newValue === 'string' ? normalizePixel(newValue) : null;
  }

  protected override showEditor_(): void {
    const index = BRUSH_PIXELS.indexOf(this.getValue() ?? BRIGHTEST);
    // Switching the brush changes no program, so it fires no event and can't be undone.
    Blockly.Events.disable();
    try {
      this.setValue(BRUSH_PIXELS[(index + 1) % BRUSH_PIXELS.length]);
    } finally {
      Blockly.Events.enable();
    }
  }
}

/** A button that applies an image action to the pixels of its block. */
export class FieldImageAction extends ToolbarSlot<string> {
  override CURSOR = 'pointer';

  constructor(
    private readonly action: ImageActionKey,
    position?: ImageToolbarPosition,
  ) {
    super(action, position);
    this.setTooltip(() => Blockly.Msg[action] ?? action);
  }

  static override fromJson(options: ToolbarActionConfig): FieldImageAction {
    return new FieldImageAction(options.action ?? 'IMAGE_CLEAR', options.position);
  }

  protected drawContent(group: SVGGElement): void {
    this.drawButton(group);
    const icon = ACTION_ICONS[this.action];
    if (!icon) return;
    const svg = createIconSvg(icon, 'edu-image-tool-icon');
    svg.setAttribute('x', String((SLOT_WIDTH - PIXEL_SIZE) / 2));
    svg.setAttribute('width', String(PIXEL_SIZE));
    svg.setAttribute('height', String(PIXEL_SIZE));
    group.append(svg);
  }

  protected override showEditor_(): void {
    const block = this.getSourceBlock();
    if (block) runImageAction(block, this.action);
  }
}
