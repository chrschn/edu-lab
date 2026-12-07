import { t } from '@edulab/i18n';
import { useState } from 'react';
import type { KeyboardEvent, PointerEvent, ReactElement } from 'react';
import { useLabStore } from '../../store/use_lab_store.js';

export interface NnChartPoint {
  epoch: number;
  value: number;
}

const WIDTH = 320;
const HEIGHT = 150;
/** Room for the value labels left of the plot and the end value right of it. */
const LEFT = 46;
const RIGHT = 58;
const TOP = 12;
const BOTTOM = 22;

/** A line of one value over the epochs, with a crosshair that reads out the nearest epoch. */
export function NnLineChart({
  title,
  points,
  format,
  fromZero = false,
}: {
  title: string;
  points: readonly NnChartPoint[];
  format: (value: number) => string;
  /** Whether the value axis starts at 0, as for a loss. */
  fromZero?: boolean;
}): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const [active, setActive] = useState<number | null>(null);
  const first = points[0];
  const last = points.at(-1);

  if (!first || !last || points.length < 2) {
    return (
      <figure className="edu-nn-chart">
        <figcaption className="edu-nn-chart-title">{title}</figcaption>
        <p className="edu-help-text">{t('NN_CHART_EMPTY', undefined, locale)}</p>
      </figure>
    );
  }

  const values = points.map((p) => p.value);
  let low = fromZero ? Math.min(0, ...values) : Math.min(...values);
  let high = Math.max(...values);
  if (high - low < 1e-9) {
    low -= 0.5;
    high += 0.5;
  }
  const x = (epoch: number) =>
    LEFT + ((epoch - first.epoch) / Math.max(1, last.epoch - first.epoch)) * (WIDTH - LEFT - RIGHT);
  const y = (value: number) => TOP + ((high - value) / (high - low)) * (HEIGHT - TOP - BOTTOM);
  const path = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(p.epoch)},${y(p.value)}`).join('');
  const grid = [low, (low + high) / 2, high];
  const point = active === null ? undefined : points[active];

  /** Snaps the crosshair to the point nearest the pointer. */
  const onPointerMove = (event: PointerEvent<SVGRectElement>) => {
    const box = event.currentTarget.ownerSVGElement?.getBoundingClientRect();
    if (!box) return;
    const px = ((event.clientX - box.left) / box.width) * WIDTH;
    let nearest = 0;
    points.forEach((p, i) => {
      if (Math.abs(x(p.epoch) - px) < Math.abs(x(points[nearest]?.epoch ?? 0) - px)) nearest = i;
    });
    setActive(nearest);
  };

  const onKeyDown = (event: KeyboardEvent<SVGSVGElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const step = event.key === 'ArrowLeft' ? -1 : 1;
    setActive((i) => Math.min(points.length - 1, Math.max(0, (i ?? points.length - 1) + step)));
  };

  const readout = (p: NnChartPoint) =>
    t('NN_CHART_POINT', { epoch: String(p.epoch), value: format(p.value) }, locale);

  return (
    <figure className="edu-nn-chart">
      <figcaption className="edu-nn-chart-title">{title}</figcaption>
      <svg
        className="edu-nn-chart-svg"
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        tabIndex={0}
        role="img"
        aria-label={`${title}. ${readout(first)}. ${readout(last)}.`}
        onKeyDown={onKeyDown}
        onFocus={() => setActive(points.length - 1)}
        onBlur={() => setActive(null)}
      >
        {grid.map((value, i) => (
          <g key={i} className="edu-nn-chart-grid">
            <line x1={LEFT} x2={WIDTH - RIGHT} y1={y(value)} y2={y(value)} />
            <text x={LEFT - 6} y={y(value)}>
              {format(value)}
            </text>
          </g>
        ))}
        <g className="edu-nn-chart-axis">
          <text x={LEFT} y={HEIGHT - 6}>
            {first.epoch}
          </text>
          <text x={WIDTH - RIGHT} y={HEIGHT - 6}>
            {last.epoch}
          </text>
        </g>
        <path className="edu-nn-chart-line" d={path} />
        <text className="edu-nn-chart-end" x={WIDTH - RIGHT + 6} y={y(last.value)}>
          {format(last.value)}
        </text>
        {point && (
          <g className="edu-nn-chart-cursor">
            <line x1={x(point.epoch)} x2={x(point.epoch)} y1={TOP} y2={HEIGHT - BOTTOM} />
            <circle cx={x(point.epoch)} cy={y(point.value)} r={4} />
            <text x={Math.min(Math.max(x(point.epoch), LEFT + 50), WIDTH - RIGHT - 50)} y={TOP}>
              {readout(point)}
            </text>
          </g>
        )}
        <rect
          className="edu-nn-chart-hit"
          x={LEFT}
          y={0}
          width={WIDTH - LEFT - RIGHT}
          height={HEIGHT}
          onPointerMove={onPointerMove}
          onPointerLeave={() => setActive(null)}
        />
      </svg>
    </figure>
  );
}
