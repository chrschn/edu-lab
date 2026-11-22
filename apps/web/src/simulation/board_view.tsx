import { useEffect, useMemo, useRef, useState } from 'react';
import type { RobotView } from '@edulab/protocol';
import type { PointerEvent, ReactElement } from 'react';
import {
  KEY_PORTS_ATTRIBUTE,
  PIN_GROUND_ATTRIBUTE,
  PIN_PORT_ATTRIBUTE,
  prepareRobotViewSvg,
  RobotViewPainter,
} from './robot_view_svg.js';
import { robotViewState } from './robot_view_state.js';
import { getSimulationScene } from './simulation_engine.js';
import './board_view.css';

const ROBOT_VIEW_SVG_LOADERS = new Map(
  Object.entries(
    import.meta.glob<string>('../../../../packages/platforms/assets/robot_views/*.svg', {
      query: '?raw',
      import: 'default',
    }),
  ).map(([path, load]) => [path.slice(path.lastIndexOf('/') + 1), load]),
);

/** Prepared markup of each robot view by SVG file. */
const markupCache = new Map<string, string>();

/** The markup of `view`, or `undefined` while its SVG is being fetched. */
function useRobotViewMarkup(view: RobotView): string | undefined {
  const [, setLoaded] = useState(0);
  const markup = markupCache.get(view.file);
  useEffect(() => {
    if (markupCache.has(view.file)) return;
    let cancelled = false;
    void ROBOT_VIEW_SVG_LOADERS.get(view.file)?.().then((source) => {
      markupCache.set(view.file, prepareRobotViewSvg(source, view));
      if (!cancelled) setLoaded((n) => n + 1);
    });
    return () => {
      cancelled = true;
    };
  }, [view]);
  return markup;
}

/** Presses or releases the buttons `ports` of the simulated robot. */
function pressKeys(ports: readonly string[], pressed: boolean): void {
  const scene = getSimulationScene();
  const robot = scene.robots[0];
  if (!robot) return;
  for (const port of ports) scene.setKeyPressed(robot, port, pressed);
}

/** Touches the pin `port` of the simulated robot, or lets go of it. */
function touchPin(port: string, touched: boolean): void {
  const scene = getSimulationScene();
  const robot = scene.robots[0];
  if (robot) scene.setPinInput(robot, port, { touched });
}

/** Button or pin held down with the pointer, and how to let go of it. */
interface Held {
  /** The elements shown pressed: the buttons, or the pin and its ground pin. */
  elements: Element[];
  release: () => void;
}

/** What pressing `target` holds down: a button or a touchable pin. */
function holdAt(target: Element): Held | undefined {
  const key = target.closest(`[${KEY_PORTS_ATTRIBUTE}]`);
  const ports = key?.getAttribute(KEY_PORTS_ATTRIBUTE)?.split(',');
  if (key && ports) {
    pressKeys(ports, true);
    // A key that presses several buttons, e.g. A+B, shows those buttons pressed as well.
    const keys = Array.from(key.closest('svg')?.querySelectorAll(`[${KEY_PORTS_ATTRIBUTE}]`) ?? []);
    const pressed = keys.filter((other) =>
      other
        .getAttribute(KEY_PORTS_ATTRIBUTE)
        ?.split(',')
        .every((port) => ports.includes(port)),
    );
    return {
      elements: pressed.includes(key) ? pressed : [key, ...pressed],
      release: () => pressKeys(ports, false),
    };
  }
  const pin = target.closest(`[${PIN_PORT_ATTRIBUTE}]`);
  const port = pin?.getAttribute(PIN_PORT_ATTRIBUTE);
  if (pin && port) {
    touchPin(port, true);
    const groundId = pin.getAttribute(PIN_GROUND_ATTRIBUTE);
    const ground = groundId ? pin.closest('svg')?.querySelector(`#${CSS.escape(groundId)}`) : null;
    return {
      elements: ground ? [pin, ground] : [pin],
      release: () => touchPin(port, false),
    };
  }
  return undefined;
}

/** The simulated robot drawn by its view, with buttons to press and pins to touch. */
export function BoardPicture({
  view,
  className = '',
}: {
  view: RobotView;
  className?: string;
}): ReactElement {
  const markup = useRobotViewMarkup(view);
  // React writes the markup again whenever this object changes, which would replace the elements
  // the painter updates.
  const html = useMemo(() => ({ __html: markup ?? '' }), [markup]);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const heldRef = useRef<Held | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !markup) return;
    const painter = new RobotViewPainter(host, view);
    let frame = 0;
    const update = () => {
      painter.paint(robotViewState(getSimulationScene().robots[0], view, Date.now()));
      frame = requestAnimationFrame(update);
    };
    update();
    return () => cancelAnimationFrame(frame);
  }, [markup, view]);

  const release = () => {
    const held = heldRef.current;
    if (!held) return;
    heldRef.current = null;
    for (const element of held.elements) element.classList.remove('pressed');
    held.release();
  };

  // A button held while the picture goes away is released.
  useEffect(() => release, []);

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !(e.target instanceof Element)) return;
    release();
    const held = holdAt(e.target);
    if (!held) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    heldRef.current = held;
    for (const element of held.elements) element.classList.add('pressed');
  };

  return (
    <div
      ref={hostRef}
      className={`edu-robot-view ${className}`}
      onPointerDown={onPointerDown}
      onPointerUp={release}
      onPointerCancel={release}
      dangerouslySetInnerHTML={html}
    />
  );
}
