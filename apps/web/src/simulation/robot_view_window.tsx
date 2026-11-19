import { t } from '@edulab/i18n';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { RobotView } from '@edulab/protocol';
import type { PointerEvent, ReactElement } from 'react';
import { useLabStore } from '../store/use_lab_store.js';
import { FloatingWindow } from './floating_window.js';
import { GesturePanel } from './gesture_panel.js';
import { KEY_PORTS_ATTRIBUTE, prepareRobotViewSvg, RobotViewPainter } from './robot_view_svg.js';
import { robotViewState } from './robot_view_state.js';
import { getSimulationScene } from './simulation_engine.js';
import './robot_view_window.css';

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

/** Button held down with the pointer. */
interface HeldKey {
  element: Element;
  ports: string[];
}

/** The simulated robot drawn by its view, with buttons that can be pressed. */
function RobotViewPicture({ view }: { view: RobotView }): ReactElement {
  const markup = useRobotViewMarkup(view);
  // React writes the markup again whenever this object changes, which would replace the elements
  // the painter updates.
  const html = useMemo(() => ({ __html: markup ?? '' }), [markup]);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const heldRef = useRef<HeldKey | null>(null);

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
    held.element.classList.remove('pressed');
    pressKeys(held.ports, false);
  };

  // A button held while the window closes is released.
  useEffect(() => release, []);

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !(e.target instanceof Element)) return;
    const element = e.target.closest(`[${KEY_PORTS_ATTRIBUTE}]`);
    const ports = element?.getAttribute(KEY_PORTS_ATTRIBUTE)?.split(',');
    if (!element || !ports) return;
    e.preventDefault();
    release();
    e.currentTarget.setPointerCapture(e.pointerId);
    heldRef.current = { element, ports };
    element.classList.add('pressed');
    pressKeys(ports, true);
  };

  return (
    <div
      ref={hostRef}
      className="edu-robot-view"
      onPointerDown={onPointerDown}
      onPointerUp={release}
      onPointerCancel={release}
      dangerouslySetInnerHTML={html}
    />
  );
}

/** The floating robot window of `view`. */
function SimRobotViewFrame({ view }: { view: RobotView }): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const position = useLabStore((s) => s.simRobotViewPosition);
  const setPosition = useLabStore((s) => s.setSimRobotViewPosition);
  const setOpen = useLabStore((s) => s.setSimRobotViewOpen);
  return (
    <FloatingWindow
      id="simRobotView"
      title={view.name}
      closeLabel={t('SIM_WINDOW_CLOSE', undefined, locale)}
      className="edu-sim-robot-view"
      position={position}
      onMove={setPosition}
      onClose={() => setOpen(false)}
      initialCorner="bottom-right"
    >
      <RobotViewPicture view={view} />
      <GesturePanel />
    </FloatingWindow>
  );
}

/** The floating window with the robot's front view, while the SIM drawer is active. */
export function SimRobotViewWindow(): ReactElement | null {
  const view = useLabStore((s) => s.manifest.robotView);
  const visible = useLabStore((s) => s.activeDrawer === 'sim' && s.simRobotViewOpen);
  return visible && view ? <SimRobotViewFrame view={view} /> : null;
}
