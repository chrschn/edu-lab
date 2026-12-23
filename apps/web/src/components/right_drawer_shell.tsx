import { t } from '@edulab/i18n';
import { Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { KeyboardEvent, PointerEvent, ReactElement, TransitionEvent } from 'react';
import { setDeletePanel } from '../blockly/delete_panel.js';
import { Icon } from '../icons/icon.js';
import type { DrawerId } from '../store/use_lab_store.js';
import { useLabStore } from '../store/use_lab_store.js';
import { DRAWER_PANELS, panelEntries } from './panels.js';
import './right_drawer_shell.css';

const FALLBACK_DRAWER_WIDTH_PX = 520;
const MIN_DRAWER_WIDTH_PX = 320;
const MIN_WORKSPACE_WIDTH_PX = 300;
const KEYBOARD_RESIZE_STEP_PX = 20;
const DRAWER_PANEL_ID = 'eduDrawerPanel';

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
  const availableDrawers = useLabStore(
    useShallow((s) =>
      panelEntries(DRAWER_PANELS)
        .filter(([, panel]) => panel.isAvailable?.(s) ?? true)
        .map(([drawer]) => drawer),
    ),
  );
  const badgedDrawers = useLabStore(
    useShallow((s) =>
      panelEntries(DRAWER_PANELS)
        .filter(([, panel]) => panel.hasBadge?.(s) ?? false)
        .map(([drawer]) => drawer),
    ),
  );
  // Only the simulation can be maximized; the other drawers keep their width.
  const maximized = useLabStore((s) => s.activeDrawer === 'sim' && s.simMaximized);

  const slotRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLElement | null>(null);
  const legalRef = useRef<HTMLDivElement | null>(null);
  const [legalOpen, setLegalOpen] = useState(false);
  const [resizing, setResizing] = useState(false);
  const [autoWidthPx, setAutoWidthPx] = useState(FALLBACK_DRAWER_WIDTH_PX);
  const [maxWidthPx, setMaxWidthPx] = useState(Number.POSITIVE_INFINITY);
  const isOpen = activeDrawer !== null;
  const widthPx = Math.min(drawerWidthPx ?? autoWidthPx, maxWidthPx);

  // Keeps the last drawer mounted while the panel slides closed; cleared once the slide ends.
  const [shownDrawer, setShownDrawer] = useState<DrawerId | null>(activeDrawer);
  if (activeDrawer && activeDrawer !== shownDrawer) setShownDrawer(activeDrawer);
  const shownTab = shownDrawer ? DRAWER_PANELS[shownDrawer] : undefined;
  const ShownDrawer = shownTab?.component;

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

  // Blocks dropped on the open drawer are deleted, so none land hidden behind it.
  useEffect(() => {
    setDeletePanel(isOpen ? panelRef.current : null);
    return () => setDeletePanel(null);
  }, [isOpen, shownDrawer]);

  useEffect(() => {
    if (!legalOpen) return;
    const onPointerDown = (e: PointerEvent | globalThis.PointerEvent) => {
      if (e.target instanceof Node && !legalRef.current?.contains(e.target)) setLegalOpen(false);
    };
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') setLegalOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [legalOpen]);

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
        className={`edu-drawer-slot ${isOpen ? 'open' : ''} ${sliding ? 'sliding' : ''} ${resizing ? 'resizing' : ''} ${maximized ? 'maximized' : ''}`}
        style={{ '--edu-drawer-width': `${widthPx}px` }}
        onTransitionEnd={handleTransitionEnd}
      >
        {shownDrawer && (
          <aside
            ref={panelRef}
            id={DRAWER_PANEL_ID}
            className="edu-drawer-panel"
            inert={!activeDrawer}
            aria-label={shownTab ? t(shownTab.labelKey, undefined, locale) : undefined}
          >
            {!maximized && (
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
            )}
            <div className="edu-drawer-body">
              <Suspense fallback={null}>{ShownDrawer && <ShownDrawer />}</Suspense>
            </div>
          </aside>
        )}
      </div>

      {/* Right-Hand Vertical Drawer Handle Strip */}
      <div className="edu-drawer-strip">
        {availableDrawers.map((drawer) => {
          const { icon, labelKey } = DRAWER_PANELS[drawer];
          return (
            <button
              key={drawer}
              className={`edu-drawer-tab ${activeDrawer === drawer ? 'active' : ''}`}
              onClick={() => setActiveDrawer(activeDrawer === drawer ? null : drawer)}
              aria-expanded={activeDrawer === drawer}
              aria-controls={DRAWER_PANEL_ID}
            >
              <span className="edu-drawer-tab-icon">
                <Icon name={icon} />
                {badgedDrawers.includes(drawer) && <span className="edu-drawer-tab-badge" />}
              </span>
              <span className="edu-drawer-tab-label">{t(labelKey, undefined, locale)}</span>
            </button>
          );
        })}

        <div ref={legalRef} className="edu-drawer-legal">
          <button
            type="button"
            className="edu-drawer-legal-btn"
            aria-haspopup="menu"
            aria-expanded={legalOpen}
            aria-label={t('LEGAL_MENU_LABEL', undefined, locale)}
            title={t('LEGAL_MENU_LABEL', undefined, locale)}
            onClick={() => setLegalOpen((open) => !open)}
          >
            <Icon name="info" />
          </button>
          {legalOpen && (
            <div className="edu-drawer-legal-popover" role="menu">
              <a
                role="menuitem"
                href="/imprint"
                target="_blank"
                rel="noopener"
                onClick={() => setLegalOpen(false)}
              >
                {t('IMPRINT_TITLE', undefined, locale)}
              </a>
              <a
                role="menuitem"
                href="/privacy"
                target="_blank"
                rel="noopener"
                onClick={() => setLegalOpen(false)}
              >
                {t('PRIVACY_TITLE', undefined, locale)}
              </a>
              <a
                role="menuitem"
                href="/licenses.txt"
                target="_blank"
                rel="noopener"
                onClick={() => setLegalOpen(false)}
              >
                {t('LICENSES_TITLE', undefined, locale)}
              </a>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
