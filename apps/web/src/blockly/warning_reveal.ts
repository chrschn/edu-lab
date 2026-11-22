/** Briefly opens the warnings of blocks whose diagnostics prevent a run. */
import * as Blockly from 'blockly';

/** How long revealed warnings stay open, in ms. */
const REVEAL_MS = 5000;

export interface WarningReveals {
  /** Opens the warnings of `blockIds` and closes them after `REVEAL_MS`. */
  reveal: (blockIds: readonly string[]) => void;
  stop: () => void;
}

/** Reveals warnings in `ws`; a warning the user opens or closes by its icon stays as they left it. */
export function watchWarningReveals(ws: Blockly.WorkspaceSvg): WarningReveals {
  // Blockly opens bubbles asynchronously: `opening` until it reports them open, then `revealed`.
  const opening = new Set<string>();
  const revealed = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const listener = (evt: Blockly.Events.Abstract) => {
    if (!(evt instanceof Blockly.Events.BubbleOpen)) return;
    const { blockId, bubbleType, isOpen } = evt;
    if (bubbleType !== Blockly.Events.BubbleType.WARNING || !blockId) return;
    if (isOpen && opening.delete(blockId)) {
      revealed.add(blockId);
    } else {
      // Any other toggle is the user's, or the close below.
      revealed.delete(blockId);
    }
  };
  ws.addChangeListener(listener);

  const close = () => {
    timer = undefined;
    for (const id of revealed) {
      void ws.getBlockById(id)?.getIcon(Blockly.icons.IconType.WARNING)?.setBubbleVisible(false);
    }
    revealed.clear();
  };

  const reveal = (blockIds: readonly string[]) => {
    for (const id of blockIds) {
      const icon = ws.getBlockById(id)?.getIcon(Blockly.icons.IconType.WARNING);
      // An open warning was revealed before, which restarts its time, or opened by the user.
      if (!icon || icon.bubbleIsVisible()) continue;
      opening.add(id);
      void icon.setBubbleVisible(true);
    }
    clearTimeout(timer);
    timer = setTimeout(close, REVEAL_MS);
  };

  return {
    reveal,
    stop: () => {
      ws.removeChangeListener(listener);
      clearTimeout(timer);
    },
  };
}
