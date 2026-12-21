import type { Tier } from '@edulab/protocol';
import type { BlocklyWorkspaceState } from '@edulab/core-ast';
import { t } from '@edulab/i18n';
import * as Blockly from 'blockly';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { createPortal } from 'react-dom';
import {
  robotTransport,
  runProgramOnRobot,
  stopProgramOnRobot,
} from '../hardware/hardware_runner.js';
import { Icon } from '../icons/icon.js';
import type { IconName } from '../icons/icons.js';
import { shareProgramLink } from '../share/share_button.js';
import { isDiagnosticShown, useLabStore } from '../store/use_lab_store.js';
import { DEFAULT_START_POSITION } from '../store/program_slice.js';
import './blockly_workspace_pane.css';
import { registerNepoBlocks } from './nepo_blocks.js';
import { readBlockSourcesFromLab } from './program_preview.js';
import { buildDynamicBlocklyToolbox } from './toolbox_builder.js';
import { FUNCTIONS_CATEGORY, functionsFlyout } from './procedure_blocks.js';
import { updateToolboxKeepingSelection } from './toolbox_category.js';
import { VARIABLES_CATEGORY, variablesFlyout } from './variable_blocks.js';
import {
  flyoutLabel,
  loadWorkspaceState,
  lockArduinoLoopBlock,
  saveWorkspaceState,
} from './blockly_typing.js';
import { setBlocklyLocale } from './blockly_locale.js';
import { searchToolbox } from './toolbox_search.js';
import { setLabWorkspace } from './lab_workspace.js';
import { addPanelDeleteArea } from './panel_delete_area.js';
import { TYPE_HINT_RENDERER } from './type_hint_renderer.js';
import { watchTypeHints } from './type_hints.js';
import { watchWarningReveals } from './warning_reveal.js';
import { setRobotOnlyText } from './robot_only_icon.js';
import type { WarningReveals } from './warning_reveal.js';

/** Width of the Blockly area in CSS px below which the toolbox shows only icons. */
const COMPACT_TOOLBOX_BELOW_PX = 768;

/** The options of the tier switch on top of the toolbox. */
const TIERS: ReadonlyArray<{
  tier: Tier;
  icon: IconName;
  labelKey: string;
  tooltipKey: string;
}> = [
  {
    tier: 'beginner',
    icon: 'level1',
    labelKey: 'TIER_BEGINNER_SHORT',
    tooltipKey: 'TIER_BEGINNER',
  },
  {
    tier: 'expert',
    icon: 'level2',
    labelKey: 'TIER_EXPERT_SHORT',
    tooltipKey: 'TIER_EXPERT',
  },
];

/** Class of the top block of a stack outside the program. */
const DETACHED_CLASS = 'edu-block-detached';

/** Replaces the blocks by `state`, resetting to an empty workspace if Blockly rejects them. */
function safeLoadWorkspace(ws: Blockly.WorkspaceSvg, state: BlocklyWorkspaceState): boolean {
  try {
    loadWorkspaceState(state, ws);
    lockArduinoLoopBlock(ws, useLabStore.getState().manifest.codegen.runtime);
    return true;
  } catch {
    ws.clear();
    const { locale, showToast, updateWorkspaceState } = useLabStore.getState();
    updateWorkspaceState(saveWorkspaceState(ws));
    showToast('error', t('SHARE_LINK_INVALID', undefined, locale));
    return false;
  }
}

/** Replaces the blocks by `state` and writes Blockly's normalized state back to the store. */
function reloadWorkspace(ws: Blockly.WorkspaceSvg, state: BlocklyWorkspaceState): void {
  Blockly.Events.disable();
  let loaded = false;
  try {
    loaded = safeLoadWorkspace(ws, state);
  } finally {
    Blockly.Events.enable();
  }
  markDetachedStacks(ws);
  if (loaded) useLabStore.getState().updateWorkspaceState(saveWorkspaceState(ws));
}

/** Resets the zoom and shows the blocks' top left corner where a new program's start block sits. */
function scrollToProgram(ws: Blockly.WorkspaceSvg): void {
  ws.setScale(ws.options.zoomOptions.startScale);
  const bounds = ws.getBlocksBoundingBox();
  // `scroll` places workspace point p at p * scale + (x, y) in the view.
  ws.scroll(
    (DEFAULT_START_POSITION.x - bounds.left) * ws.scale,
    (DEFAULT_START_POSITION.y - bounds.top) * ws.scale,
  );
}

/** Moves detached top-level block groups to the end of `canvas` so they paint above active ones. */
function raiseDetachedStacks(canvas: Element | null): void {
  if (!canvas) return;
  let seenDetached = false;
  let needsReorder = false;
  const detached: Element[] = [];
  for (const child of canvas.children) {
    if (child.classList.contains(DETACHED_CLASS)) {
      seenDetached = true;
      detached.push(child);
    } else if (seenDetached) {
      needsReorder = true;
    }
  }
  if (!needsReorder) return;
  for (const child of detached) {
    canvas.appendChild(child);
  }
}

/** Keeps detached stacks above active stacks whenever Blockly reorders blocks on the canvas. */
function watchDetachedStackOrder(ws: Blockly.WorkspaceSvg): () => void {
  const canvas = ws.getBlockCanvas();
  if (!canvas) return () => undefined;
  const observer = new MutationObserver(() => {
    raiseDetachedStacks(canvas);
    observer.takeRecords();
  });
  observer.observe(canvas, { childList: true });
  return () => observer.disconnect();
}

/** Assigns the `DETACHED_CLASS` to block stacks that are not part of the program. */
function markDetachedStacks(ws: Blockly.WorkspaceSvg): void {
  for (const block of ws.getAllBlocks(false)) {
    const detached =
      !block.getParent() && (block.previousConnection !== null || block.outputConnection !== null);
    const root = block.getSvgRoot();
    if (detached) {
      Blockly.utils.dom.addClass(root, DETACHED_CLASS);
    } else {
      Blockly.utils.dom.removeClass(root, DETACHED_CLASS);
    }
  }
  raiseDetachedStacks(ws.getBlockCanvas());
}

/** Shows the search results for `query` in the toolbox flyout. */
function showSearchResults(
  ws: Blockly.WorkspaceSvg,
  toolboxDef: Blockly.utils.toolbox.ToolboxInfo,
  query: string,
  locale: string,
): void {
  const toolbox = ws.getToolbox();
  if (!(toolbox instanceof Blockly.Toolbox)) return;
  const flyout = toolbox.getFlyout();
  if (!query.trim()) {
    // Close the results, but not a category the user opened.
    if (!toolbox.getSelectedItem()) flyout?.hide();
    return;
  }
  toolbox.clearSelection();
  const results = searchToolbox(toolboxDef, query, (custom) =>
    Blockly.utils.toolbox.convertFlyoutDefToJsonArray(
      ws.getToolboxCategoryCallback(custom)?.(ws) ?? null,
    ),
  );
  const noResults = t('TOOLBOX_SEARCH_NO_RESULTS', { query: query.trim() }, locale);
  flyout?.show(results.length > 0 ? results : [flyoutLabel(noResults, 'edu-search-empty')]);
  flyout?.scrollToStart();
}

/** Program tab: the Blockly workspace with the tier switch, block search, and run buttons. */
export function BlocklyWorkspacePane(): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const manifest = useLabStore((s) => s.manifest);
  const robotBusy = useLabStore((s) => s.robotLink.state === 'busy');
  const canStopRobot = !!robotTransport(manifest)?.supportsInterrupt;
  const tier = useLabStore((s) => s.tier);
  const activeExtensions = useLabStore((s) => s.activeExtensions);
  const loadedPxtExtensions = useLabStore((s) => s.loadedPxtExtensions);
  const configuration = useLabStore((s) => s.configuration);
  const diagnostics = useLabStore((s) => s.diagnostics);
  const diagnosticsReveal = useLabStore((s) => s.diagnosticsReveal);
  const simDrawerOpen = useLabStore((s) => s.activeDrawer === 'sim');
  const workspaceRevision = useLabStore((s) => s.workspaceRevision);
  const updateWorkspaceState = useLabStore((s) => s.updateWorkspaceState);
  const setTier = useLabStore((s) => s.setTier);

  const blocklyDivRef = useRef<HTMLDivElement | null>(null);
  const workspaceRef = useRef<Blockly.WorkspaceSvg | null>(null);
  const warningRevealsRef = useRef<WarningReveals | null>(null);
  const revealIdRef = useRef<number | undefined>(undefined);
  const robotFabBarRef = useRef<HTMLDivElement | null>(null);
  const [toolboxHeaderHost, setToolboxHeaderHost] = useState<HTMLDivElement | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const dynamicToolbox = useMemo(
    () =>
      buildDynamicBlocklyToolbox(
        manifest,
        configuration,
        tier,
        activeExtensions,
        loadedPxtExtensions,
        locale,
      ),
    [manifest, configuration, tier, activeExtensions, loadedPxtExtensions, locale],
  );

  // Inject Blockly.
  useEffect(() => {
    registerNepoBlocks();
    readBlockSourcesFromLab();
    setBlocklyLocale(locale);

    if (!blocklyDivRef.current) {
      return;
    }

    const ws = Blockly.inject(blocklyDivRef.current, {
      media: `${import.meta.env.BASE_URL}blockly/media/`,
      renderer: TYPE_HINT_RENDERER,
      toolbox: dynamicToolbox,
      trashcan: true,
      zoom: {
        controls: true,
        wheel: false,
        startScale: 1.0,
      },
      move: {
        scrollbars: true,
        drag: true,
        wheel: false,
      },
      grid: {
        spacing: 20,
        length: 3,
        colour: '#e0e6e9',
        snap: true,
      },
    });
    workspaceRef.current = ws;
    ws.registerToolboxCategoryCallback(VARIABLES_CATEGORY, variablesFlyout);
    ws.registerToolboxCategoryCallback(FUNCTIONS_CATEGORY, functionsFlyout);
    addPanelDeleteArea(ws);

    // Host for the tier switch and the block search, kept above the categories.
    const toolboxDiv = (ws.getToolbox() as Blockly.Toolbox | null)?.HtmlDiv;
    if (toolboxDiv) {
      const headerHost = document.createElement('div');
      headerHost.className = 'edu-toolbox-header';
      toolboxDiv.prepend(headerHost);
      setToolboxHeaderHost(headerHost);
    }

    // Not subscribed: the Blockly workspace is the source of truth while mounted
    const initialLoaded = safeLoadWorkspace(ws, useLabStore.getState().workspaceState);
    markDetachedStacks(ws);
    if (initialLoaded) updateWorkspaceState(saveWorkspaceState(ws));
    scrollToProgram(ws);

    const listener = (evt: Blockly.Events.Abstract) => {
      if (evt instanceof Blockly.Events.ToolboxItemSelect && evt.newItem) setSearchQuery('');
      if (evt.isUiEvent) return;
      // Skip intermediate typing events in text fields, wait for the final update.
      if (evt.type === Blockly.Events.BLOCK_FIELD_INTERMEDIATE_CHANGE) return;
      // The store recompiles the program on every edit.
      markDetachedStacks(ws);
      // Loading a program records no undo steps, so only edits mark the lab as changed.
      if (evt.recordUndo) useLabStore.getState().markLabChanged();
      updateWorkspaceState(saveWorkspaceState(ws));
    };
    ws.addChangeListener(listener);
    const stopDetachedOrder = watchDetachedStackOrder(ws);
    const stopTypeHints = watchTypeHints(ws);
    warningRevealsRef.current = watchWarningReveals(ws);
    // A refusal from before the workspace was mounted is not revealed again.
    revealIdRef.current = useLabStore.getState().diagnosticsReveal?.id;
    // Last, so actions waiting for the workspace see its program and their edits are saved.
    setLabWorkspace(ws);

    // Blockly only re-lays out on window resizes, so also follow container resizes, and keep the
    // run buttons left of the trashcan.
    const container = blocklyDivRef.current;
    // The toolbox width changes with the tier and the compact mode.
    const resizeObserver = new ResizeObserver(() => {
      Blockly.svgResize(ws);
      const trashRect = ws.trashcan?.getBoundingRectangle();
      const fabBar = robotFabBarRef.current;
      if (!trashRect || !fabBar) return;
      fabBar.style.setProperty('--edu-fab-left', `${toolboxDiv?.offsetWidth ?? 0}px`);
      fabBar.style.setProperty(
        '--edu-fab-center-bottom',
        `${container.clientHeight - (trashRect.top + trashRect.bottom) / 2}px`,
      );
    });
    resizeObserver.observe(container);
    if (toolboxDiv) resizeObserver.observe(toolboxDiv);

    return () => {
      resizeObserver.disconnect();
      ws.removeChangeListener(listener);
      stopDetachedOrder();
      stopTypeHints();
      warningRevealsRef.current?.stop();
      warningRevealsRef.current = null;
      ws.dispose();
      workspaceRef.current = null;
      setLabWorkspace(null);
      setToolboxHeaderHost(null);
    };
    // Blockly is injected once per mount; later toolbox and locale changes are applied by the
    // effects below, so they must not re-create the workspace.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Below this width, as in the legacy lab, the toolbox shows only icons to leave room for blocks.
  useEffect(() => {
    const div = blocklyDivRef.current;
    if (!div) return;
    const resizeObserver = new ResizeObserver(() => {
      const compact = div.clientWidth < COMPACT_TOOLBOX_BELOW_PX;
      if (div.classList.contains('compact') === compact) return;
      div.classList.toggle('compact', compact);
      // The compact toolbox has no search field, so its results could not be changed or closed.
      if (compact) setSearchQuery('');
      // The toolbox changes its width, which moves the flyout and the canvas.
      const ws = workspaceRef.current;
      if (ws) Blockly.svgResize(ws);
    });
    resizeObserver.observe(div);
    return () => resizeObserver.disconnect();
  }, []);

  // The header may widen the toolbox, so re-layout the workspace once it is rendered.
  useEffect(() => {
    const ws = workspaceRef.current;
    if (ws && toolboxHeaderHost) Blockly.svgResize(ws);
  }, [toolboxHeaderHost]);

  // Swap the toolbox in place when the robot, configuration, tier, or extensions change.
  useEffect(() => {
    const ws = workspaceRef.current;
    if (ws) updateToolboxKeepingSelection(ws, dynamicToolbox);
  }, [dynamicToolbox]);

  // Reload the workspace when the store replaces the program, e.g. on a robot change.
  // Must run before the diagnostics effect below so warnings are attached to the new blocks.
  useEffect(() => {
    const ws = workspaceRef.current;
    if (!ws || workspaceRevision === 0) return;
    reloadWorkspace(ws, useLabStore.getState().workspaceState);
    scrollToProgram(ws);
  }, [workspaceRevision]);

  // Blocks take their texts from `Blockly.Msg` when they are created, so a new language re-creates
  // them from the current program. Like the reload above, it runs before the diagnostics effect.
  const blocklyLocaleRef = useRef(locale);
  useEffect(() => {
    const ws = workspaceRef.current;
    if (!ws || blocklyLocaleRef.current === locale) return;
    blocklyLocaleRef.current = locale;
    setBlocklyLocale(locale);
    // Blockly labels the workspace for screen readers only when it is injected.
    Blockly.utils.aria.setState(
      ws.getInjectionDiv(),
      Blockly.utils.aria.State.LABEL,
      Blockly.Msg['WORKSPACE_ARIA_LABEL'],
    );
    // An open flyout keeps the blocks it was opened with, so close it.
    (ws.getToolbox() as Blockly.Toolbox | null)?.clearSelection();
    ws.getFlyout()?.hide();
    const { scrollX, scrollY } = ws;
    reloadWorkspace(ws, saveWorkspaceState(ws));
    ws.scroll(scrollX, scrollY);
  }, [locale]);

  // Runs after the toolbox and locale updates above, so the results follow a new tier or language.
  useEffect(() => {
    const ws = workspaceRef.current;
    if (ws) showSearchResults(ws, dynamicToolbox, searchQuery, locale);
  }, [searchQuery, dynamicToolbox, locale]);

  /** Shows the results again, e.g. after dragging a block out of the flyout closed it. */
  const reopenSearchResults = () => {
    const ws = workspaceRef.current;
    if (ws && searchQuery.trim() && !ws.getToolbox()?.getFlyout()?.isVisible()) {
      showSearchResults(ws, dynamicToolbox, searchQuery, locale);
    }
  };

  const clearSearch = () => {
    setSearchQuery('');
    searchInputRef.current?.focus();
  };

  // Attach validation warnings to the offending blocks. Their bubbles open only by a click on the
  // warning icon, or briefly when a run is refused. Blocks that work on the robot only get an "i"
  // instead, while the simulation is open, since that is where they behave differently.
  useEffect(() => {
    const ws = workspaceRef.current;
    if (!ws) return;
    const shown = diagnostics.filter((d) => isDiagnosticShown(d, diagnosticsReveal));
    const message = (blockId: string, robotOnly: boolean) => {
      const diag = shown.find(
        (d) => d.blockId === blockId && (d.code === 'ROBOT_ONLY') === robotOnly,
      );
      return diag ? t(diag.messageI18nKey, diag.messageParams, locale) : null;
    };
    for (const block of ws.getAllBlocks(false)) {
      const warning = message(block.id, false);
      if ((block.getIcon(Blockly.icons.IconType.WARNING)?.getText() ?? null) !== warning) {
        block.setWarningText(warning);
      }
      setRobotOnlyText(block, simDrawerOpen ? message(block.id, true) : null);
    }
  }, [diagnostics, diagnosticsReveal, locale, workspaceRevision, simDrawerOpen]);

  useEffect(() => {
    if (!diagnosticsReveal || diagnosticsReveal.id === revealIdRef.current) return;
    revealIdRef.current = diagnosticsReveal.id;
    warningRevealsRef.current?.reveal(diagnosticsReveal.blockIds);
  }, [diagnosticsReveal]);

  return (
    <>
      <div ref={blocklyDivRef} className="edu-blockly-div" />
      {toolboxHeaderHost &&
        createPortal(
          <>
            <div
              className="edu-tier-switch"
              role="radiogroup"
              aria-label={t('TIER_LABEL', undefined, locale)}
            >
              {TIERS.map(({ tier: level, icon, labelKey, tooltipKey }) => (
                <button
                  key={level}
                  role="radio"
                  aria-checked={tier === level}
                  className={`edu-tier-option ${tier === level ? 'active' : ''}`}
                  onClick={() => setTier(level)}
                  title={t(tooltipKey, undefined, locale)}
                >
                  <Icon name={icon} />
                  <span className="edu-tier-label">{t(labelKey, undefined, locale)}</span>
                </button>
              ))}
            </div>
            <div className="edu-toolbox-search" role="search">
              {/* A label, so that clicking the icon focuses the input. */}
              <label
                className="edu-toolbox-search-field"
                title={t('TOOLBOX_SEARCH_PLACEHOLDER', undefined, locale)}
              >
                <Icon name="search" className="edu-toolbox-search-icon" />
                <input
                  ref={searchInputRef}
                  type="search"
                  className="edu-toolbox-search-input"
                  value={searchQuery}
                  placeholder={t('TOOLBOX_SEARCH_PLACEHOLDER', undefined, locale)}
                  aria-label={t('TOOLBOX_SEARCH_PLACEHOLDER', undefined, locale)}
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onFocus={reopenSearchResults}
                  onClick={reopenSearchResults}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') clearSearch();
                  }}
                />
              </label>
              {searchQuery && (
                <button
                  type="button"
                  className="edu-toolbox-search-clear"
                  onClick={clearSearch}
                  title={t('TOOLBOX_SEARCH_CLEAR', undefined, locale)}
                  aria-label={t('TOOLBOX_SEARCH_CLEAR', undefined, locale)}
                >
                  <Icon name="close" />
                </button>
              )}
            </div>
          </>,
          toolboxHeaderHost,
        )}
      <div ref={robotFabBarRef} className="edu-fab-bar robot">
        {/* Robots that can stop a program get a play/stop toggle; others a play button that looks
            disabled while the program runs. */}
        {canStopRobot && robotBusy ? (
          <button
            className="edu-fab-btn icon stop"
            onClick={stopProgramOnRobot}
            title={t('MENU_STOP_ROBOT', undefined, locale)}
            aria-label={t('MENU_STOP_ROBOT', undefined, locale)}
          >
            <Icon name="stop" />
          </button>
        ) : (
          <button
            className={`edu-fab-btn icon${robotBusy ? ' busy' : ''}`}
            onClick={runProgramOnRobot}
            title={t('MENU_RUN_ON_ROBOT', undefined, locale)}
            aria-label={t('MENU_RUN_ON_ROBOT', undefined, locale)}
            aria-disabled={robotBusy}
          >
            <Icon name="play" />
          </button>
        )}
        <button
          className="edu-fab-btn icon secondary"
          onClick={() => void shareProgramLink()}
          title={t('MENU_SHARE_PROGRAM', undefined, locale)}
          aria-label={t('MENU_SHARE_PROGRAM', undefined, locale)}
        >
          <Icon name="share" />
        </button>
      </div>
    </>
  );
}
