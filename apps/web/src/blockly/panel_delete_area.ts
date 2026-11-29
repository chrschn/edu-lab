/** A panel beside the program workspace that deletes the blocks dropped on it, like the toolbox. */
import * as Blockly from 'blockly';

/** The root element's class while something is dragged, which keeps it visible over the drawers. */
const DRAGGING_CLASS = 'edu-block-dragging';

let deletePanel: HTMLElement | null = null;

/** Sets the panel that deletes the blocks dropped on it, or `null` once it is gone. */
export function setDeletePanel(panel: HTMLElement | null): void {
  deletePanel = panel;
}

/** Whether a pointer event is over the delete panel. */
export function isOverDeletePanel(e: PointerEvent): boolean {
  const rect = deletePanel?.getBoundingClientRect();
  return (
    !!rect &&
    e.clientX >= rect.left &&
    e.clientX <= rect.right &&
    e.clientY >= rect.top &&
    e.clientY <= rect.bottom
  );
}

class PanelDeleteArea extends Blockly.DeleteArea {
  override id = 'eduPanelDeleteArea';

  override getClientRect(): Blockly.utils.Rect | null {
    const rect = deletePanel?.getBoundingClientRect();
    if (!rect || rect.width === 0) return null;
    return new Blockly.utils.Rect(rect.top, rect.bottom, rect.left, rect.right);
  }
}

class LabDragger extends Blockly.dragging.Dragger {
  override onDragStart(e: PointerEvent): void {
    // Blockly measures the drag targets only on resizes, and the drawers open and resize.
    this.workspace.recordDragTargets();
    document.documentElement.classList.add(DRAGGING_CLASS);
    super.onDragStart(e);
  }

  override onDragEnd(e: PointerEvent): void {
    try {
      super.onDragEnd(e);
    } finally {
      document.documentElement.classList.remove(DRAGGING_CLASS);
    }
  }
}

/** Makes the delete panel a delete area of the workspace. */
export function addPanelDeleteArea(ws: Blockly.WorkspaceSvg): void {
  // Replaces the default dragger, since drags out of the flyout don't use the workspace's plugins.
  Blockly.registry.register(
    Blockly.registry.Type.BLOCK_DRAGGER,
    Blockly.registry.DEFAULT,
    LabDragger,
    true,
  );
  ws.getComponentManager().addComponent({
    component: new PanelDeleteArea(),
    weight: 1,
    capabilities: [
      Blockly.ComponentManager.Capability.DELETE_AREA,
      Blockly.ComponentManager.Capability.DRAG_TARGET,
    ],
  });
}
