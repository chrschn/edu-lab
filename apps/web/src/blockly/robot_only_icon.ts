import * as Blockly from 'blockly';
import { ICONS } from '../icons/icons.js';

/** Size of the icon on the block, in workspace units, as Blockly's warning icon. */
const SIZE = 17;

/** The "i" on blocks that the simulation only stands in for; its tooltip says why. */
export class RobotOnlyIcon extends Blockly.icons.Icon {
  static readonly TYPE = new Blockly.icons.IconType<RobotOnlyIcon>('edu_robot_only');
  /** Before the warning icon (weight 2), so both stay in a fixed order. */
  static readonly WEIGHT = 1;

  constructor(sourceBlock: Blockly.Block, text: string) {
    super(sourceBlock);
    this.setTooltip(text);
  }

  override getType(): Blockly.icons.IconType<RobotOnlyIcon> {
    return RobotOnlyIcon.TYPE;
  }

  override initView(pointerdownListener: (e: PointerEvent) => void): void {
    if (this.svgRoot) return;
    super.initView(pointerdownListener);
    const icon = ICONS.statusInfo;
    const [, minY, width] = icon.viewBox.split(' ').map(Number);
    const scale = SIZE / width;
    // The "i" is cut out of the circle, so this keeps the pointer on the icon there too.
    Blockly.utils.dom.createSvgElement(
      Blockly.utils.Svg.RECT,
      { width: SIZE, height: SIZE, fill: 'transparent' },
      this.svgRoot,
    );
    for (const shape of icon.shapes) {
      Blockly.utils.dom.createSvgElement(
        Blockly.utils.Svg.PATH,
        {
          class: 'blocklyIconShape',
          d: shape.d,
          transform: `scale(${scale}) translate(0 ${-minY})`,
        },
        this.svgRoot,
      );
    }
    if (this.svgRoot) Blockly.utils.dom.addClass(this.svgRoot, 'edu-robot-only-icon');
  }

  override getWeight(): number {
    return RobotOnlyIcon.WEIGHT;
  }

  override getSize(): Blockly.utils.Size {
    return new Blockly.utils.Size(SIZE, SIZE);
  }

  override isShownWhenCollapsed(): boolean {
    return true;
  }

  /** The tooltip text; empty if it isn't a text. */
  getText(): string {
    const tip = this.getTooltip();
    return typeof tip === 'string' ? tip : '';
  }
}

/** Shows the icon with `text` on the block, or removes it for `null`. */
export function setRobotOnlyText(block: Blockly.BlockSvg, text: string | null): void {
  const icon = block.getIcon(RobotOnlyIcon.TYPE);
  if ((icon?.getText() ?? null) === text) return;
  if (icon) block.removeIcon(RobotOnlyIcon.TYPE);
  if (text !== null) block.addIcon(new RobotOnlyIcon(block, text));
}
