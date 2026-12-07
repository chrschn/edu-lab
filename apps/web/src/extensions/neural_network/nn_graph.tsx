import { withLayerSize } from '@edulab/core-ast';
import { t } from '@edulab/i18n';
import type { LocaleCode } from '@edulab/i18n';
import type { NeuralNetwork } from '@edulab/protocol';
import { NN_MAX_LAYER_SIZE } from '@edulab/protocol';
import { useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, MouseEvent, ReactElement } from 'react';
import { useLabStore } from '../../store/use_lab_store.js';
import type { NnEdit } from './nn_edit_popover.js';
import type { NnExploreView } from './nn_explore.js';
import type { NnParam } from './nn_learn.js';
import { NnEditPopover } from './nn_edit_popover.js';
import type { NnLinkLayout, NnNodeLayout } from './nn_layout.js';
import { formatNnValue, NEURON_RADIUS, nnLayout } from './nn_layout.js';

/** Thinnest and thickest connection, for weight 0 and the largest weight. */
const MIN_LINK_WIDTH = 1.5;
const MAX_LINK_WIDTH = 9;

/** What the pointer or keyboard focus is on: a neuron by name, or a link by its neurons. */
type NnHover = { name: string } | { from: string; to: string } | null;

/** Runs `action` on a click, Enter or Space, so SVG shapes work as buttons. */
function buttonProps(label: string, action: (target: Element) => void) {
  return {
    role: 'button',
    tabIndex: 0,
    'aria-label': label,
    onClick: (event: MouseEvent<SVGElement>) => action(event.currentTarget),
    onKeyDown: (event: KeyboardEvent<SVGElement>) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      action(event.currentTarget);
    },
  };
}

function layerTitle(layer: number, layerCount: number, locale: LocaleCode): string {
  if (layer === 0) return t('NN_LAYER_INPUTS', undefined, locale);
  if (layer === layerCount - 1) return t('NN_LAYER_OUTPUTS', undefined, locale);
  return t('NN_LAYER_HIDDEN', { number: String(layer) }, locale);
}

function linkClass(link: NnLinkLayout): string {
  if (link.weight > 0) return 'positive';
  return link.weight < 0 ? 'negative' : 'zero';
}

/** The network as neurons in layers, with buttons to resize layers and edit what is clicked. */
export function NnGraph({
  nn,
  explore,
  selection,
}: {
  nn: NeuralNetwork;
  explore?: NnExploreView;
  /** In Learn, clicking a weight or bias selects it instead of editing it. */
  selection?: { selected: NnParam | null; onSelect: (param: NnParam) => void };
}): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const layout = useMemo(() => nnLayout(nn), [nn]);
  const containerRef = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<NnHover>(null);
  const [edit, setEdit] = useState<NnEdit | null>(null);
  const precision = nn.precision ?? 2;
  const layerSizes = [
    nn.inputs.length,
    ...nn.hiddenNeurons.map((l) => l.length),
    nn.outputs.length,
  ];

  /** Opens the editor `at` builds below `target`, e.g. the clicked neuron. */
  const openEditor = (target: Element, at: (x: number, y: number) => NnEdit) => {
    const box = target.getBoundingClientRect();
    const origin = containerRef.current?.getBoundingClientRect();
    setEdit(
      at(box.left + box.width / 2 - (origin?.left ?? 0), box.bottom - (origin?.top ?? 0) + 6),
    );
  };

  const resize = (layer: number, delta: number) => {
    const size = (layerSizes[layer] ?? 1) + delta;
    useLabStore.getState().setNeuralNetwork(withLayerSize(nn, layer, size));
  };

  // Without a pointer, Explore highlights the inputs of the neuron it computed last.
  const isLit = (link: NnLinkLayout) =>
    hover === null
      ? explore?.last !== undefined && link.to.name === explore.last
      : 'name' in hover
        ? link.from.name === hover.name || link.to.name === hover.name
        : link.from.name === hover.from && link.to.name === hover.to;

  const nodeClass = (name: string) =>
    [
      hover && 'name' in hover && hover.name === name ? 'lit' : '',
      explore?.values.has(name) ? 'computed' : '',
      explore?.next === name ? 'next' : '',
    ].join(' ');

  const isSelected = (param: NnParam) =>
    JSON.stringify(selection?.selected) === JSON.stringify(param);

  /** Selects `param` in Learn, or else opens its editor below the clicked `target`. */
  const pick = (param: NnParam, target: Element) => {
    if (selection) selection.onSelect(param);
    else openEditor(target, (x, y) => ({ ...param, x, y }));
  };

  const linkWidth = (link: NnLinkLayout) =>
    MIN_LINK_WIDTH + ((MAX_LINK_WIDTH - MIN_LINK_WIDTH) * Math.abs(link.weight)) / layout.maxWeight;

  const node = (n: NnNodeLayout) => (
    <g key={n.name} className="edu-nn-node">
      <circle
        cx={n.x}
        cy={n.y}
        r={NEURON_RADIUS}
        className={nodeClass(n.name)}
        onMouseEnter={() => setHover({ name: n.name })}
        onMouseLeave={() => setHover(null)}
        onFocus={() => setHover({ name: n.name })}
        onBlur={() => setHover(null)}
        {...(selection
          ? {}
          : buttonProps(t('NN_EDIT_NAME', { name: n.name }, locale), (target) =>
              openEditor(target, (x, y) => ({ kind: 'name', name: n.name, x, y })),
            ))}
      />
      <text x={n.x} y={n.y} className="edu-nn-node-name">
        {n.name}
      </text>
      {explore?.values.has(n.name) && (
        <g className="edu-nn-value">
          <rect x={n.x - 30} y={n.y - NEURON_RADIUS - 24} width={60} height={20} rx={10} />
          <text x={n.x} y={n.y - NEURON_RADIUS - 14}>
            {formatNnValue(explore.values.get(n.name) ?? 0, precision, locale)}
          </text>
        </g>
      )}
      {n.bias !== undefined && (
        <g
          className={`edu-nn-bias ${isSelected({ kind: 'bias', name: n.name }) ? 'selected' : ''}`}
          {...buttonProps(t('NN_EDIT_BIAS', { name: n.name }, locale), (target) =>
            pick({ kind: 'bias', name: n.name }, target),
          )}
        >
          <title>{t('NN_BIAS', undefined, locale)}</title>
          <rect x={n.x - 26} y={n.y + NEURON_RADIUS + 4} width={52} height={18} rx={9} />
          <text x={n.x} y={n.y + NEURON_RADIUS + 13}>
            {formatNnValue(n.bias, precision, locale)}
          </text>
        </g>
      )}
    </g>
  );

  const link = (l: NnLinkLayout) => {
    const lit = isLit(l);
    const param: NnParam = { kind: 'weight', from: l.from.name, to: l.to.name };
    const selected = isSelected(param);
    const label = t('NN_EDIT_WEIGHT', { from: l.from.name, to: l.to.name }, locale);
    return (
      <g
        key={`${l.from.name}>${l.to.name}`}
        className={`edu-nn-link ${linkClass(l)} ${lit || selected ? 'lit' : ''} ${selected ? 'selected' : ''}`}
      >
        <line
          x1={l.from.x + NEURON_RADIUS}
          y1={l.from.y}
          x2={l.to.x - NEURON_RADIUS}
          y2={l.to.y}
          strokeWidth={linkWidth(l)}
        />
        <line
          className="edu-nn-link-hit"
          x1={l.from.x + NEURON_RADIUS}
          y1={l.from.y}
          x2={l.to.x - NEURON_RADIUS}
          y2={l.to.y}
          onMouseEnter={() => setHover({ from: l.from.name, to: l.to.name })}
          onMouseLeave={() => setHover(null)}
          onFocus={() => setHover({ from: l.from.name, to: l.to.name })}
          onBlur={() => setHover(null)}
          {...buttonProps(label, (target) => pick(param, target))}
        />
      </g>
    );
  };

  // Weights are labelled only where the pointer is, so dense networks stay readable.
  const weightLabel = (l: NnLinkLayout) => {
    // At a third of the way, the labels of links into the same neuron don't overlap.
    const x = l.from.x + (l.to.x - l.from.x) * 0.36;
    const y = l.from.y + (l.to.y - l.from.y) * 0.36;
    return (
      <text key={`w${l.from.name}>${l.to.name}`} x={x} y={y} className="edu-nn-weight-label">
        {formatNnValue(l.weight, precision, locale)}
      </text>
    );
  };

  const layerCount = layout.layerX.length;
  return (
    <div className="edu-nn-graph" ref={containerRef}>
      <svg
        className="edu-nn-svg"
        viewBox={`0 0 ${layout.width} ${layout.height}`}
        style={{ '--edu-nn-width': `${layout.width}px`, '--edu-nn-height': `${layout.height}px` }}
        role="group"
        aria-label={t('TAB_NN', undefined, locale)}
      >
        {layout.layerX.map((x, l) => {
          const size = layerSizes[l] ?? 0;
          return (
            <g key={`layer${l}`} className="edu-nn-layer-header">
              <text x={x} y={layout.headerY - 12} className="edu-nn-layer-title">
                {layerTitle(l, layerCount, locale)}
              </text>
              <g
                className={`edu-nn-layer-btn ${size <= 1 ? 'disabled' : ''}`}
                aria-disabled={size <= 1}
                {...buttonProps(t('NN_REMOVE_NEURON', undefined, locale), () => resize(l, -1))}
              >
                <rect x={x - 34} y={layout.headerY} width={26} height={22} rx={6} />
                <text x={x - 21} y={layout.headerY + 11}>
                  −
                </text>
              </g>
              <g
                className={`edu-nn-layer-btn ${size >= NN_MAX_LAYER_SIZE ? 'disabled' : ''}`}
                aria-disabled={size >= NN_MAX_LAYER_SIZE}
                {...buttonProps(t('NN_ADD_NEURON', undefined, locale), () => resize(l, 1))}
              >
                <rect x={x + 8} y={layout.headerY} width={26} height={22} rx={6} />
                <text x={x + 21} y={layout.headerY + 11}>
                  +
                </text>
              </g>
            </g>
          );
        })}
        <g>{layout.links.map(link)}</g>
        <g>{layout.nodes.map(node)}</g>
        <g>
          {layout.links
            .filter(
              (l) => isLit(l) || isSelected({ kind: 'weight', from: l.from.name, to: l.to.name }),
            )
            .map(weightLabel)}
        </g>
      </svg>
      {edit && (
        <NnEditPopover key={JSON.stringify(edit)} edit={edit} onClose={() => setEdit(null)} />
      )}
    </div>
  );
}
