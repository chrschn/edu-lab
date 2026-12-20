/** Tracks the panel beside the program workspace that deletes blocks dropped on it. */

let deletePanel: HTMLElement | null = null;

/** Returns the current delete panel element, if mounted. */
export function getDeletePanel(): HTMLElement | null {
  return deletePanel;
}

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
