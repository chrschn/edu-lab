import { t } from '@edulab/i18n';
import { simBackgroundsFor } from '@edulab/platforms';
import { obstacleCorners, showsBoard } from '@edulab/simulator';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ObstacleCorner, SimulationScene } from '@edulab/simulator';
import type { PointerEvent, ReactElement } from 'react';
import { Icon } from '../icons/icon.js';
import { useLabStore } from '../store/use_lab_store.js';
import { BoardPicture } from './board_view.js';
import {
  clientToSceneLength,
  clientToScenePoint,
  drawSimulationSceneOnCanvas,
  OBSTACLE_HANDLE_RADIUS_PX,
  sceneFitScale,
} from './canvas_renderer.js';
import type { SceneOrientation } from './canvas_renderer.js';
import {
  getSimulationScene,
  publishSimulationTelemetry,
  resetSimulationScene,
  useSimTelemetry,
} from './simulation_engine.js';
import './simulation_drawer.css';

/** The dragged object, and the offset from the pointer to its placed point, in scene cm. */
interface SceneDrag {
  kind: 'robot' | 'obstacle';
  id: string;
  grabDx: number;
  grabDy: number;
  /** The corner that resizes the obstacle, instead of moving it. */
  corner?: ObstacleCorner;
}

type CanvasCursor = 'none' | 'grab' | 'grabbing' | 'nwse-resize' | 'nesw-resize';

/** Distance from a corner handle's center within which it can be grabbed, in CSS px. */
const HANDLE_GRAB_RADIUS_PX = OBSTACLE_HANDLE_RADIUS_PX + 5;

/** Resize cursor along the diagonal through `corner` on screen, where portrait swaps them. */
function resizeCursor(corner: ObstacleCorner): CanvasCursor {
  const falling = corner === 0 || corner === 2;
  const portrait = useLabStore.getState().simOrientation === 'portrait';
  return falling !== portrait ? 'nwse-resize' : 'nesw-resize';
}

/** The orientation in which the scene shows largest in `drawer`, below `area`'s top edge. */
function bestOrientation(
  drawer: HTMLElement,
  area: HTMLElement,
  scene: SimulationScene,
): SceneOrientation | undefined {
  const paddingBottom = Number.parseFloat(getComputedStyle(drawer).paddingBottom) || 0;
  const width = area.clientWidth;
  const height =
    drawer.getBoundingClientRect().bottom - paddingBottom - area.getBoundingClientRect().top;
  if (width <= 0 || height <= 0) return undefined;
  return sceneFitScale(width, height, scene, 'portrait') >
    sceneFitScale(width, height, scene, 'landscape')
    ? 'portrait'
    : 'landscape';
}

/** What a drag starting at scene point (`x`, `y`) would move. */
function grabAt(
  scene: SimulationScene,
  x: number,
  y: number,
  selectedObstacleId: string | undefined,
  handleRadius: number,
): SceneDrag | undefined {
  // Handles are drawn on top, so they come first, then robots, then obstacles.
  const selected = scene.obstacles.find((o) => o.id === selectedObstacleId);
  const corner = selected && scene.obstacleCornerAt(selected, x, y, handleRadius);
  if (selected && corner !== undefined) {
    const { x: cx, y: cy } = obstacleCorners(selected)[corner];
    return { kind: 'obstacle', id: selected.id, grabDx: cx - x, grabDy: cy - y, corner };
  }
  const robot = scene.robotAt(x, y);
  if (robot)
    return { kind: 'robot', id: robot.id, grabDx: robot.pose.x - x, grabDy: robot.pose.y - y };
  const obstacle = scene.obstacleAt(x, y);
  if (obstacle)
    return { kind: 'obstacle', id: obstacle.id, grabDx: obstacle.x - x, grabDy: obstacle.y - y };
  return undefined;
}

/** Cursor showing what a drag at the pointer would do. */
function hoverCursor(drag: SceneDrag | undefined): CanvasCursor {
  if (!drag) return 'none';
  return drag.corner !== undefined ? resizeCursor(drag.corner) : 'grab';
}

/** "SIM" drawer: draws the simulation scene, with its controls and drag and drop of objects. */
export function SimulationDrawer(): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const simRunning = useLabStore((s) => s.simRunning);
  const setSimRunning = useLabStore((s) => s.setSimRunning);
  const backgroundIndex = useLabStore((s) => s.simBackgroundIndex);
  const backgroundCount = useLabStore((s) => simBackgroundsFor(s.manifest).length);
  const cycleSimBackground = useLabStore((s) => s.cycleSimBackground);
  const simPenDown = useLabStore((s) => s.simPenDown);
  const toggleSimPen = useLabStore((s) => s.toggleSimPen);
  const simMaximized = useLabStore((s) => s.simMaximized);
  const toggleSimMaximized = useLabStore((s) => s.toggleSimMaximized);
  // Subscribed so that the canvas takes the aspect ratio of the scene once it is rebuilt
  const backgroundId = useSimTelemetry((t) => t.backgroundId);
  const orientation = useLabStore((s) => s.simOrientation);
  const setSimOrientation = useLabStore((s) => s.setSimOrientation);
  const displayText = useSimTelemetry((t) => t.displayText);
  const simValuesOpen = useLabStore((s) => s.simValuesOpen);
  const setSimValuesOpen = useLabStore((s) => s.setSimValuesOpen);
  const hasRobotView = useLabStore((s) => !!s.manifest.robotView);
  const robotView = useLabStore((s) => s.manifest.robotView);
  // A stationary board is shown as it is, without the floor, pen and turning.
  const board = useLabStore((s) => showsBoard(s.manifest, s.configuration)) && !!robotView;
  const simRobotViewOpen = useLabStore((s) => s.simRobotViewOpen);
  const setSimRobotViewOpen = useLabStore((s) => s.setSimRobotViewOpen);
  const hasRobotOnlyBlocks = useLabStore((s) => s.diagnostics.some((d) => d.code === 'ROBOT_ONLY'));

  const drawerRef = useRef<HTMLDivElement | null>(null);
  const controlsRef = useRef<HTMLDivElement | null>(null);
  const canvasAreaRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragRef = useRef<SceneDrag | null>(null);
  /** Obstacle clicked last, which shows corner handles to resize it. */
  const selectedObstacleIdRef = useRef<string | undefined>(undefined);
  const [canvasCursor, setCanvasCursor] = useState<CanvasCursor>('none');

  // Canvas render loop (drawing only; stepping happens in the simulation engine)
  useEffect(() => {
    let animId = 0;
    const renderFrame = () => {
      const ctx = canvasRef.current?.getContext('2d');
      if (ctx) {
        drawSimulationSceneOnCanvas(
          ctx,
          getSimulationScene(),
          useLabStore.getState().simOrientation,
          {
            obstacleId: selectedObstacleIdRef.current,
            activeCorner: dragRef.current?.corner,
          },
        );
      }
      animId = requestAnimationFrame(renderFrame);
    };
    animId = requestAnimationFrame(renderFrame);
    return () => cancelAnimationFrame(animId);
  }, []);

  // Match the canvas bitmap to its displayed size, so the scene zooms with the drawer width
  // and stays sharp on high-DPI screens.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const resizeObserver = new ResizeObserver(() => {
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.max(1, Math.round(canvas.clientWidth * dpr));
      canvas.height = Math.max(1, Math.round(canvas.clientHeight * dpr));
    });
    resizeObserver.observe(canvas);
    return () => resizeObserver.disconnect();
  }, []);

  useLayoutEffect(() => {
    const drawer = drawerRef.current;
    const controls = controlsRef.current;
    const area = canvasAreaRef.current;
    if (!drawer || !controls || !area) return;
    const measure = () => {
      const height = area.getBoundingClientRect().top - drawer.getBoundingClientRect().top;
      drawer.style.setProperty('--edu-sim-controls-height', `${height}px`);
    };
    measure();
    const resizeObserver = new ResizeObserver(measure);
    resizeObserver.observe(controls);
    // The canvas area also moves when the notice below the controls appears or disappears.
    resizeObserver.observe(area);
    return () => resizeObserver.disconnect();
  }, []);

  // Turn the scene to fit the drawer best on specific events.
  const fittedMaximizedRef = useRef(simMaximized);
  useLayoutEffect(() => {
    const drawer = drawerRef.current;
    const area = canvasAreaRef.current;
    const currentScene = getSimulationScene();
    const background = currentScene.background?.id ?? null;
    const { simOrientationBackground } = useLabStore.getState();
    const toggledMaximized = fittedMaximizedRef.current !== simMaximized;
    fittedMaximizedRef.current = simMaximized;
    if (!drawer || !area || !background || board) return;
    if (background === simOrientationBackground && !toggledMaximized) return;
    const best = bestOrientation(drawer, area, currentScene);
    if (best) setSimOrientation(best, background);
  }, [backgroundId, simMaximized, setSimOrientation, board]);

  const scene = getSimulationScene();
  const shownAspect =
    orientation === 'portrait' ? scene.height / scene.width : scene.width / scene.height;

  const scenePoint = (e: PointerEvent<HTMLCanvasElement>) =>
    clientToScenePoint(
      e.currentTarget,
      getSimulationScene(),
      useLabStore.getState().simOrientation,
      e.clientX,
      e.clientY,
    );

  /** What a drag starting at the pointer of `e` would move. */
  const grabAtPointer = (e: PointerEvent<HTMLCanvasElement>) => {
    const currentScene = getSimulationScene();
    const p = scenePoint(e);
    const handleRadius = clientToSceneLength(
      e.currentTarget,
      currentScene,
      useLabStore.getState().simOrientation,
      HANDLE_GRAB_RADIUS_PX,
    );
    return grabAt(currentScene, p.x, p.y, selectedObstacleIdRef.current, handleRadius);
  };

  const onPointerDown = (e: PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    const drag = grabAtPointer(e);
    // Clicking an obstacle selects it; clicking anything else clears the selection.
    selectedObstacleIdRef.current = drag?.kind === 'obstacle' ? drag.id : undefined;
    if (!drag) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = drag;
    setCanvasCursor(drag.corner !== undefined ? resizeCursor(drag.corner) : 'grabbing');
  };

  const onPointerMove = (e: PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (!drag) {
      setCanvasCursor(hoverCursor(grabAtPointer(e)));
      return;
    }
    // The scene may have been rebuilt during the drag, so look the dragged item up again.
    const p = scenePoint(e);
    const currentScene = getSimulationScene();
    const [x, y] = [p.x + drag.grabDx, p.y + drag.grabDy];
    let placed = false;
    if (drag.kind === 'robot') {
      const robot = currentScene.robots.find((r) => r.id === drag.id);
      placed = !!robot && currentScene.placeRobot(robot, x, y);
    } else {
      const obstacle = currentScene.obstacles.find((o) => o.id === drag.id);
      if (obstacle) {
        placed =
          drag.corner !== undefined
            ? currentScene.resizeObstacle(obstacle, drag.corner, x, y)
            : currentScene.placeObstacle(obstacle, x, y);
      }
    }
    if (placed) publishSimulationTelemetry();
  };

  const endDrag = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!dragRef.current) return;
    dragRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setCanvasCursor(hoverCursor(grabAtPointer(e)));
  };

  return (
    <div ref={drawerRef} className="edu-sim-drawer" style={{ '--edu-sim-aspect': shownAspect }}>
      <div ref={controlsRef} className="edu-row edu-sim-controls">
        <button
          className="edu-tier-btn icon"
          onClick={() => {
            setSimRunning(false);
            selectedObstacleIdRef.current = undefined;
            resetSimulationScene();
          }}
          title={t('MENU_SIM_RESET', undefined, locale)}
          aria-label={t('MENU_SIM_RESET', undefined, locale)}
        >
          <Icon name="reset" />
        </button>
        {!board && (
          <button
            className={`edu-tier-btn icon ${simPenDown ? 'active' : ''}`}
            onClick={toggleSimPen}
            title={t('MENU_SIM_PEN_TOOLTIP', undefined, locale)}
            aria-label={t('MENU_SIM_PEN', undefined, locale)}
            aria-pressed={simPenDown}
          >
            <Icon name="pen" />
          </button>
        )}
        {!board && backgroundCount > 1 && (
          <button
            className="edu-tier-btn icon"
            onClick={cycleSimBackground}
            title={`${t('MENU_SIM_SCENE_TOOLTIP', undefined, locale)} (${backgroundIndex + 1}/${backgroundCount})`}
            aria-label={`${t('MENU_SIM_SCENE', undefined, locale)} (${backgroundIndex + 1}/${backgroundCount})`}
          >
            <Icon name="image" />
          </button>
        )}
        {!board && (
          <button
            className={`edu-tier-btn icon ${orientation === 'portrait' ? 'active' : ''}`}
            onClick={() =>
              setSimOrientation(
                orientation === 'portrait' ? 'landscape' : 'portrait',
                getSimulationScene().background?.id ?? null,
              )
            }
            title={t('MENU_SIM_PORTRAIT_TOOLTIP', undefined, locale)}
            aria-label={t('MENU_SIM_PORTRAIT', undefined, locale)}
            aria-pressed={orientation === 'portrait'}
          >
            <Icon name="rotate" />
          </button>
        )}
        <button
          className={`edu-tier-btn icon ${simMaximized ? 'active' : ''}`}
          onClick={toggleSimMaximized}
          title={t('MENU_SIM_MAXIMIZE_TOOLTIP', undefined, locale)}
          aria-label={t('MENU_SIM_MAXIMIZE', undefined, locale)}
          aria-pressed={simMaximized}
        >
          <Icon name={simMaximized ? 'restore' : 'maximize'} />
        </button>
      </div>

      {hasRobotOnlyBlocks && (
        <div className="edu-sim-notice" role="note">
          <Icon name="statusInfo" className="edu-sim-notice-icon" />
          <span>{t('SIM_ROBOT_ONLY_NOTICE', undefined, locale)}</span>
        </div>
      )}

      <div ref={canvasAreaRef} className="edu-sim-canvas-area">
        {board && robotView ? (
          <BoardPicture view={robotView} className="edu-sim-board" />
        ) : (
          <canvas
            ref={canvasRef}
            className={`edu-sim-canvas ${canvasCursor !== 'none' ? canvasCursor : ''}`}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            onPointerLeave={() => {
              if (!dragRef.current) setCanvasCursor('none');
            }}
          />
        )}
      </div>

      {displayText && !hasRobotView && (
        <div className="edu-card edu-sim-telemetry">
          Display: <code>{displayText}</code>
        </div>
      )}

      {/* Start/stop and the windows' toggles, anchored to the drawer panel's lower-left corner */}
      <div className="edu-sim-fab-bar">
        <button
          className={`edu-fab-btn icon ${simRunning ? 'stop' : ''}`}
          onClick={() => setSimRunning((r) => !r)}
          title={t(simRunning ? 'MENU_STOP_SIM' : 'MENU_START_SIM', undefined, locale)}
          aria-label={t(simRunning ? 'MENU_STOP_SIM' : 'MENU_START_SIM', undefined, locale)}
        >
          <Icon name={simRunning ? 'stop' : 'play'} />
        </button>
        {hasRobotView && (
          <button
            className={`edu-fab-btn icon secondary ${simRobotViewOpen ? 'active' : ''}`}
            onClick={() => setSimRobotViewOpen((open) => !open)}
            title={t('MENU_SIM_ROBOT_TOOLTIP', undefined, locale)}
            aria-label={t('MENU_SIM_ROBOT', undefined, locale)}
            aria-pressed={simRobotViewOpen}
            aria-controls="simRobotView"
          >
            <Icon name="robot" />
          </button>
        )}
        <button
          className={`edu-fab-btn icon secondary ${simValuesOpen ? 'active' : ''}`}
          onClick={() => setSimValuesOpen((open) => !open)}
          title={t('MENU_SIM_VALUES_TOOLTIP', undefined, locale)}
          aria-label={t('MENU_SIM_VALUES', undefined, locale)}
          aria-pressed={simValuesOpen}
          aria-controls="simValuesPanel"
        >
          <Icon name="values" />
        </button>
      </div>
    </div>
  );
}
