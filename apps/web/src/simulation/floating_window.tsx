import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { PointerEvent, ReactElement, ReactNode, RefObject } from 'react';
import { Icon } from '../icons/icon.js';
import { useLabStore } from '../store/use_lab_store.js';
import type { FloatingWindowId, ScreenPoint } from '../store/use_lab_store.js';
import './floating_window.css';

/** Size of an element in CSS px. */
interface Size {
  width: number;
  height: number;
}

/** Smallest gap between a window and the edges of the area it floats in, in CSS px. */
export const FLOATING_WINDOW_MARGIN_PX = 8;

/** Offset of a window's initial corner from the simulation canvas's corner, inwards. */
export const FLOATING_WINDOW_CANVAS_INSET_PX = 4;

/** The position closest to `position` at which a window of `size` lies inside `bounds`. */
export function clampWindowPosition(position: ScreenPoint, size: Size, bounds: Size): ScreenPoint {
  // A window larger than `bounds` sticks to the top left.
  const clamp = (value: number, max: number) =>
    Math.max(FLOATING_WINDOW_MARGIN_PX, Math.min(value, max - FLOATING_WINDOW_MARGIN_PX));
  return {
    x: clamp(position.x, bounds.width - size.width),
    y: clamp(position.y, bounds.height - size.height),
  };
}

/** Measured sizes of the window and of the area it floats in. */
interface WindowLayout {
  size: Size;
  bounds: Size;
}

/** The measured window size, updated on every change. `undefined` until it has been measured. */
function useWindowLayout(ref: RefObject<HTMLDivElement | null>): WindowLayout | undefined {
  const [layout, setLayout] = useState<WindowLayout>();
  useLayoutEffect(() => {
    const el = ref.current;
    const parent = el?.parentElement;
    if (!el || !parent) return;
    const measure = () =>
      setLayout({
        size: { width: el.offsetWidth, height: el.offsetHeight },
        bounds: { width: parent.clientWidth, height: parent.clientHeight },
      });
    measure();
    const resizeObserver = new ResizeObserver(measure);
    resizeObserver.observe(el);
    resizeObserver.observe(parent);
    return () => resizeObserver.disconnect();
  }, [ref]);
  return layout;
}

/** Edges of the simulation canvas (right, top) and drawer (bottom), where a window starts. */
interface SimEdges {
  right: number;
  top: number;
  bottom: number;
}

/** Edges of the simulation in the area the window `ref` floats in, while `track` is set. */
function useSimEdges(ref: RefObject<HTMLDivElement | null>, track: boolean): SimEdges | undefined {
  const [edges, setEdges] = useState<SimEdges>();
  useEffect(() => {
    if (!track) return;
    let frame = 0;
    const update = () => {
      const parent = ref.current?.parentElement;
      const canvas = parent?.querySelector('.edu-sim-canvas');
      const drawer = canvas?.closest('.edu-drawer-panel');
      if (parent && canvas && drawer) {
        const parentRect = parent.getBoundingClientRect();
        const canvasRect = canvas.getBoundingClientRect();
        const next: SimEdges = {
          right: canvasRect.right - parentRect.left,
          top: canvasRect.top - parentRect.top,
          bottom: drawer.getBoundingClientRect().bottom - parentRect.top,
        };
        setEdges((prev) =>
          prev?.right === next.right && prev.top === next.top && prev.bottom === next.bottom
            ? prev
            : next,
        );
      }
      frame = requestAnimationFrame(update);
    };
    update();
    return () => cancelAnimationFrame(frame);
  }, [ref, track]);
  return edges;
}

/** Pointer offset from the window's top left corner while it is dragged. */
interface WindowDrag {
  dx: number;
  dy: number;
}

export interface FloatingWindowProps {
  id: FloatingWindowId;
  title: string;
  closeLabel: string;
  /** Additional class of the window, e.g. to set its width. */
  className: string;
  /** Top left corner where the user moved the window, or `null` if not yet moved. */
  position: ScreenPoint | null;
  onMove: (position: ScreenPoint) => void;
  onClose: () => void;
  /** Where the window starts until it is moved, right-aligned with the simulation canvas. */
  initialCorner: 'top-right' | 'bottom-right';
  children: ReactNode;
}

/** Stacking order of the backmost floating window; it stays below modal dialogs. */
const FLOATING_WINDOW_BASE_Z = 80;

/** Window floating over the main area, dragged by its title bar. */
export function FloatingWindow({
  id,
  title,
  closeLabel,
  className,
  position,
  onMove,
  onClose,
  initialCorner,
  children,
}: FloatingWindowProps): ReactElement {
  const windowRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<WindowDrag | null>(null);
  const [dragging, setDragging] = useState(false);
  const layout = useWindowLayout(windowRef);
  const sim = useSimEdges(windowRef, position === null);
  const z = useLabStore((s) => s.floatingWindowOrder.indexOf(id));
  const raise = useLabStore((s) => s.raiseFloatingWindow);

  // Opening a window brings it to the front.
  useEffect(() => raise(id), [id, raise]);

  const initialPosition = (size: Size, bounds: Size): ScreenPoint => {
    const inset = FLOATING_WINDOW_CANVAS_INSET_PX;
    const x = (sim?.right ?? bounds.width) - inset - size.width;
    if (initialCorner === 'top-right') return { x, y: sim ? sim.top + inset : 0 };
    return { x, y: (sim?.bottom ?? bounds.height) - inset - size.height };
  };

  // Clamped on every render, so a window that grows past the bottom moves up.
  const shown =
    layout &&
    clampWindowPosition(
      position ?? initialPosition(layout.size, layout.bounds),
      layout.size,
      layout.bounds,
    );

  /** Pointer position of `e` in the area the window floats in. */
  const pointerInParent = (e: PointerEvent<HTMLElement>): ScreenPoint => {
    const rect = windowRef.current?.parentElement?.getBoundingClientRect();
    return { x: e.clientX - (rect?.left ?? 0), y: e.clientY - (rect?.top ?? 0) };
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !shown) return;
    if (e.target instanceof Element && e.target.closest('button')) return;
    e.preventDefault();
    const p = pointerInParent(e);
    dragRef.current = { dx: p.x - shown.x, dy: p.y - shown.y };
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || !layout) return;
    const p = pointerInParent(e);
    onMove(clampWindowPosition({ x: p.x - drag.dx, y: p.y - drag.dy }, layout.size, layout.bounds));
  };

  const endDrag = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    dragRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setDragging(false);
  };

  return (
    <div
      ref={windowRef}
      id={id}
      role="dialog"
      aria-label={title}
      className={`edu-card edu-float-window ${className} ${shown ? '' : 'measuring'} ${dragging ? 'dragging' : ''}`}
      style={{
        '--edu-float-window-x': `${shown?.x ?? 0}px`,
        '--edu-float-window-y': `${shown?.y ?? 0}px`,
        '--edu-float-window-z': FLOATING_WINDOW_BASE_Z + Math.max(0, z),
      }}
      onPointerDownCapture={() => raise(id)}
    >
      <div
        className="edu-float-window-header"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      >
        <span>{title}</span>
        <button
          className="edu-float-window-close"
          onClick={onClose}
          title={closeLabel}
          aria-label={closeLabel}
        >
          <Icon name="close" />
        </button>
      </div>
      {children}
    </div>
  );
}
