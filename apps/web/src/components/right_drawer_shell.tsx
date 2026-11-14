import { t } from '@edulab/i18n';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent, ReactElement, TransitionEvent } from 'react';
import { SourceCodeDrawer } from '../code/source_code_drawer.js';
import { PxtExtensionDrawer } from '../extensions/pxt_extension_drawer.js';
import { Icon } from '../icons/icon.js';
import type { IconName } from '../icons/icons.js';
import { SimulationDrawer } from '../simulation/simulation_drawer.js';
import { type LabState, useLabStore } from '../store/use_lab_store.js';
import './right_drawer_shell.css';

const FALLBACK_DRAWER_WIDTH_PX = 520;
const MIN_DRAWER_WIDTH_PX = 320;
const MIN_WORKSPACE_WIDTH_PX = 300;
const KEYBOARD_RESIZE_STEP_PX = 20;
const DRAWER_PANEL_ID = 'eduDrawerPanel';

/** The tabs of the strip right of the drawer, each opening (or closing) its drawer. */
const DRAWER_TABS: ReadonlyArray<{
  drawer: NonNullable<LabState['activeDrawer']>;
  icon: IconName;
  labelKey: string;
}> = [
  { drawer: 'sim', icon: 'route', labelKey: 'DRAWER_SIM' },
  { drawer: 'code', icon: 'codeBlocks', labelKey: 'DRAWER_CODE' },
  { drawer: 'pxt', icon: 'extension', labelKey: 'DRAWER_EXTENSIONS' },
];

/** Limits the drawer width, so the workspace pane keeps a usable width. */
function clampDrawerWidth(slot: HTMLElement | null, widthPx: number): number {
  const workspace = slot?.previousElementSibling as HTMLElement | null | undefined;
  const available = slot && workspace ? slot.offsetWidth + workspace.offsetWidth : Infinity;
  const max = Math.max(MIN_DRAWER_WIDTH_PX, available - MIN_WORKSPACE_WIDTH_PX);
  return Math.round(Math.min(Math.max(widthPx, MIN_DRAWER_WIDTH_PX), max));
}

/** Drawer width until the user resizes it: half of the programming canvas. */
function computeAutoDrawerWidth(slot: HTMLElement | null): number | null {
  const main = slot?.parentElement;
  if (!slot || !main) return null;
  const strip = slot.nextElementSibling as HTMLElement | null;
  const toolbox = main.querySelector<HTMLElement>('.blocklyToolboxDiv');
  const canvasWidth = main.clientWidth - (strip?.offsetWidth ?? 0) - (toolbox?.offsetWidth ?? 0);
  return clampDrawerWidth(slot, canvasWidth / 2);
}

/** The sliding drawer on the right, with the tab strip that opens it. */
export function RightDrawerShell(): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const activeDrawer = useLabStore((s) => s.activeDrawer);
  const setActiveDrawer = useLabStore((s) => s.setActiveDrawer);
  const drawerWidthPx = useLabStore((s) => s.drawerWidthPx);

  const slotRef = useRef<HTMLDivElement | null>(null);
  const [resizing, setResizing] = useState(false);
  const [autoWidthPx, setAutoWidthPx] = useState(FALLBACK_DRAWER_WIDTH_PX);
  const [maxWidthPx, setMaxWidthPx] = useState(Number.POSITIVE_INFINITY);
  const isOpen = activeDrawer !== null;
  const widthPx = Math.min(drawerWidthPx ?? autoWidthPx, maxWidthPx);

  // Keeps the last drawer mounted while the panel slides closed; cleared once the slide ends.
  const [shownDrawer, setShownDrawer] = useState<LabState['activeDrawer']>(activeDrawer);
  if (activeDrawer && activeDrawer !== shownDrawer) setShownDrawer(activeDrawer);
  const shownTab = DRAWER_TABS.find((tab) => tab.drawer === shownDrawer);

  // Width transitions are enabled only from an open/close toggle until the slide ends.
  const [prevIsOpen, setPrevIsOpen] = useState(isOpen);
  const [sliding, setSliding] = useState(false);
  if (isOpen !== prevIsOpen) {
    setPrevIsOpen(isOpen);
    setSliding(true);
  }

  const handleTransitionEnd = (e: TransitionEvent<HTMLDivElement>): void => {
    if (e.target !== e.currentTarget || e.propertyName !== 'width') return;
    setSliding(false);
    if (!activeDrawer) setShownDrawer(null);
  };

  // Track the automatic and maximum widths as the layout changes.
  useEffect(() => {
    const main = slotRef.current?.parentElement;
    if (!main) return;
    const resizeObserver = new ResizeObserver(() => {
      setAutoWidthPx(computeAutoDrawerWidth(slotRef.current) ?? FALLBACK_DRAWER_WIDTH_PX);
      setMaxWidthPx(clampDrawerWidth(slotRef.current, Number.POSITIVE_INFINITY));
    });
    resizeObserver.observe(main);
    return () => resizeObserver.disconnect();
  }, []);

  // The toolbox width may have changed while the drawer was closed (e.g. tier switch).
  useLayoutEffect(() => {
    if (!isOpen) return;
    const auto = computeAutoDrawerWidth(slotRef.current);
    if (auto !== null) setAutoWidthPx(auto);
  }, [isOpen]);

  const resizeTo = (newWidthPx: number): void => {
    useLabStore.getState().setDrawerWidthPx(clampDrawerWidth(slotRef.current, newWidthPx));
  };

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>): void => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setResizing(true);
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>): void => {
    if (!resizing || !slotRef.current) return;
    resizeTo(slotRef.current.getBoundingClientRect().right - e.clientX);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (e.key === 'ArrowLeft') resizeTo(widthPx + KEYBOARD_RESIZE_STEP_PX);
    else if (e.key === 'ArrowRight') resizeTo(widthPx - KEYBOARD_RESIZE_STEP_PX);
    else return;
    e.preventDefault();
  };

  return (
    <>
      <div
        ref={slotRef}
        className={`edu-drawer-slot ${isOpen ? 'open' : ''} ${sliding ? 'sliding' : ''} ${resizing ? 'resizing' : ''}`}
        style={{ '--edu-drawer-width': `${widthPx}px` }}
        onTransitionEnd={handleTransitionEnd}
      >
        {shownDrawer && (
          <aside
            id={DRAWER_PANEL_ID}
            className="edu-drawer-panel"
            inert={!activeDrawer}
            aria-label={shownTab ? t(shownTab.labelKey, undefined, locale) : undefined}
          >
            <div
              className="edu-drawer-resize-handle"
              role="separator"
              aria-orientation="vertical"
              aria-valuenow={widthPx}
              aria-valuetext={`${widthPx} px`}
              aria-valuemin={MIN_DRAWER_WIDTH_PX}
              aria-valuemax={maxWidthPx}
              tabIndex={0}
              title={t('DRAWER_RESIZE_TOOLTIP', undefined, locale)}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={() => setResizing(false)}
              onPointerCancel={() => setResizing(false)}
              onDoubleClick={() => useLabStore.getState().setDrawerWidthPx(null)}
              onKeyDown={handleKeyDown}
            />
            <div className="edu-drawer-body">
              {shownDrawer === 'sim' && <SimulationDrawer />}
              {shownDrawer === 'code' && <SourceCodeDrawer />}
              {shownDrawer === 'pxt' && <PxtExtensionDrawer />}
            </div>
          </aside>
        )}
      </div>

      {/* Right-Hand Vertical Drawer Handle Strip */}
      <div className="edu-drawer-strip">
        {DRAWER_TABS.map(({ drawer, icon, labelKey }) => (
          <button
            key={drawer}
            className={`edu-drawer-tab ${activeDrawer === drawer ? 'active' : ''}`}
            onClick={() => setActiveDrawer(activeDrawer === drawer ? null : drawer)}
            aria-expanded={activeDrawer === drawer}
            aria-controls={DRAWER_PANEL_ID}
          >
            <Icon name={icon} />
            <span className="edu-drawer-tab-label">{t(labelKey, undefined, locale)}</span>
          </button>
        ))}
      </div>
    </>
  );
}
