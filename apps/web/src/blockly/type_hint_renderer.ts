/** Blockly's classic renderer (geras), plus type hints on empty inputs and free outputs. */
import * as Blockly from 'blockly';
import './type_hint_renderer.css';
import type { TypeHintKind } from './type_hints.js';
import { typeHintsOf } from './type_hints.js';

/** Name of the renderer, for the `renderer` option of `Blockly.inject`. */
export const TYPE_HINT_RENDERER = 'edu_classic';

/** A type hint path, relative to its connection. */
interface HintPath {
  connection: Blockly.RenderedConnection;
  kind: TypeHintKind;
  output: boolean;
  d: string;
}

/** The classic path object with a group holding the type hints. */
class TypeHintPathObject extends Blockly.geras.PathObject {
  private readonly hintGroup: SVGGElement;

  constructor(
    root: SVGElement,
    style: Blockly.Theme.BlockStyle,
    constants: Blockly.geras.ConstantProvider,
  ) {
    super(root, style, constants);
    this.hintGroup = Blockly.utils.dom.createSvgElement(Blockly.utils.Svg.G, {
      class: 'edu-type-hints',
    });
    // Above the block's outline, below its fields and the connection highlights.
    this.svgRoot.insertBefore(this.hintGroup, this.svgPath.nextSibling);
  }

  /** Replaces the type hints with `paths`. */
  setTypeHints(paths: readonly HintPath[], rtl: boolean): void {
    this.hintGroup.replaceChildren();
    for (const { connection, kind, output, d } of paths) {
      const offset = connection.getOffsetInBlock();
      const role = output ? 'edu-type-hint-output' : 'edu-type-hint-input';
      Blockly.utils.dom.createSvgElement(
        Blockly.utils.Svg.PATH,
        {
          class: `edu-type-hint ${role} edu-type-${kind}`,
          d,
          // Placed like Blockly's connection highlights, which share this path.
          transform: `translate(${offset.x}, ${offset.y})` + (rtl ? ' scale(-1 1)' : ''),
        },
        this.hintGroup,
      );
    }
  }
}

/** The classic drawer, which also draws the type hints. */
class TypeHintDrawer extends Blockly.geras.Drawer {
  override draw(): void {
    super.draw();
    const pathObject = this.block_.pathObject;
    if (!(pathObject instanceof TypeHintPathObject)) return;
    pathObject.setTypeHints(
      this.block_.isInsertionMarker() ? [] : this.hintPaths(),
      this.info_.RTL,
    );
  }

  private hintPaths(): HintPath[] {
    const hints = typeHintsOf(this.block_);
    const paths: HintPath[] = [];
    const add = (measurable: Blockly.blockRendering.Connection, kind: TypeHintKind | undefined) => {
      const connection = measurable.connectionModel;
      // Classic tabs have a fixed path; Blockly's `Shape` type leaves out such tabs.
      const shape = measurable.shape;
      const pathDown: unknown = 'pathDown' in shape ? shape.pathDown : undefined;
      // The cached hints follow edits a frame late, so connected ones are skipped here.
      if (!kind || connection.isConnected() || typeof pathDown !== 'string') return;
      const output = connection.type === Blockly.ConnectionType.OUTPUT_VALUE;
      const d = `m 0,0 ${pathDown}${output ? ' z' : ''}`;
      paths.push({ connection, kind, output, d });
    };
    const output = this.info_.outputConnection;
    if (output) add(output, hints.output);
    for (const row of this.info_.rows) {
      for (const elem of row.elements) {
        if (!(elem instanceof Blockly.blockRendering.InputConnection)) continue;
        const name = elem.input.name;
        add(elem, hints.inputs.get(name));
      }
    }
    return paths;
  }
}

/** The classic renderer with the type hint drawer and path object. */
class TypeHintRenderer extends Blockly.geras.Renderer {
  protected override makeDrawer_(
    block: Blockly.BlockSvg,
    info: Blockly.blockRendering.RenderInfo,
  ): Blockly.geras.Drawer {
    if (!(info instanceof Blockly.geras.RenderInfo))
      throw new Error('Expected classic render info');
    return new TypeHintDrawer(block, info);
  }

  override makePathObject(
    root: SVGElement,
    style: Blockly.Theme.BlockStyle,
  ): Blockly.geras.PathObject {
    const constants = this.getConstants();
    if (!(constants instanceof Blockly.geras.ConstantProvider)) {
      throw new Error('Expected classic constants');
    }
    return new TypeHintPathObject(root, style, constants);
  }
}

/** Registers the type hint renderer. */
export function registerTypeHintRenderer(): void {
  if (!Blockly.registry.hasItem(Blockly.registry.Type.RENDERER, TYPE_HINT_RENDERER)) {
    Blockly.blockRendering.register(TYPE_HINT_RENDERER, TypeHintRenderer);
  }
}
