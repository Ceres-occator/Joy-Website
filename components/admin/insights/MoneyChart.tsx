'use client';

import { useCallback, useMemo, useRef, useState } from 'react';
import { formatCurrency } from '@/utils/formatters';
import { formatPesoCompact, monthLabel, type ChartPoint } from '@/utils/insights';

const SERIES = [
  { key: 'value', name: 'Booking value', color: 'var(--viz-value)' },
  { key: 'collected', name: 'Collected', color: 'var(--viz-collected)' },
] as const;

const PLOT_HEIGHT = 240;
const TOP = 20;
const X_AXIS_BAND = 32;
const LEFT = 56;
const RIGHT = 72;

/** 0 → max rounded up to a clean step, about 4 ticks */
function niceTicks(max: number): number[] {
  if (max <= 0) return [0, 1000, 2000, 3000, 4000];
  const rough = max / 4;
  const magnitude = Math.pow(10, Math.floor(Math.log10(rough)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * magnitude).find((s) => s >= rough) || rough;
  const ticks: number[] = [];
  for (let v = 0; v <= max + step * 0.001; v += step) ticks.push(v);
  if (ticks[ticks.length - 1] < max) ticks.push(ticks[ticks.length - 1] + step);
  return ticks;
}

/** Width of an element, following it even when it is swapped for another (chart and table toggle) */
function useWidth() {
  const [width, setWidth] = useState(0);
  const observer = useRef<ResizeObserver | null>(null);
  const node = useRef<HTMLDivElement | null>(null);
  const ref = useCallback((el: HTMLDivElement | null) => {
    observer.current?.disconnect();
    node.current = el;
    if (!el) return;
    observer.current = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    observer.current.observe(el);
  }, []);
  return { ref, node, width };
}

type Props = { points: ChartPoint[]; thisMonth: string; showTable: boolean };

export default function MoneyChart({ points, thisMonth, showTable }: Props) {
  const { ref, node, width } = useWidth();
  const [active, setActive] = useState<number | null>(null);

  const geometry = useMemo(() => {
    const plotWidth = Math.max(120, width - LEFT - RIGHT);
    const max = Math.max(0, ...points.map((p) => Math.max(p.value, p.collected ?? 0)));
    const ticks = niceTicks(max);
    const top = ticks[ticks.length - 1] || 1;
    const x = (i: number) => LEFT + (points.length === 1 ? plotWidth / 2 : (i / (points.length - 1)) * plotWidth);
    const y = (v: number) => TOP + PLOT_HEIGHT - (Math.max(0, v) / top) * PLOT_HEIGHT;
    return { plotWidth, ticks, x, y };
  }, [points, width]);

  if (showTable) {
    return (
      <div ref={ref} className="overflow-x-auto">
        <table className="w-full text-sm">
          <caption className="sr-only">Booking value and money collected by month</caption>
          <thead>
            <tr className="border-b border-gray-200 dark:border-gray-800 text-left text-gray-600 dark:text-gray-300">
              <th scope="col" className="py-2 pr-4 font-medium">Month</th>
              <th scope="col" className="py-2 pr-4 font-medium text-right">Booking value</th>
              <th scope="col" className="py-2 font-medium text-right">Collected</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {points.map((p) => (
              <tr key={p.month} className="border-b border-gray-100 dark:border-gray-800/60 last:border-0">
                <th scope="row" className="py-2 pr-4 text-left font-normal text-gray-900 dark:text-gray-100">
                  {monthLabel(p.month, true)}
                  {p.isFuture && <span className="ml-2 text-gray-500 dark:text-gray-400">ahead</span>}
                </th>
                <td className="py-2 pr-4 text-right text-gray-900 dark:text-gray-100">{formatCurrency(p.value)}</td>
                <td className="py-2 text-right text-gray-900 dark:text-gray-100">
                  {p.collected === null ? '—' : formatCurrency(p.collected)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  const { x, y, ticks } = geometry;
  const height = TOP + PLOT_HEIGHT + X_AXIS_BAND;
  const nowIndex = points.findIndex((p) => p.month === thisMonth);
  const hasFuture = points.some((p) => p.isFuture);

  const pathFor = (key: 'value' | 'collected') => {
    const pts = points
      .map((p, i) => ({ i, v: key === 'value' ? p.value : p.collected }))
      .filter((p): p is { i: number; v: number } => p.v !== null);
    return pts.map((p, n) => `${n ? 'L' : 'M'}${x(p.i).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ');
  };

  // End labels: each line's last value, beside its end. If the two would touch, keep only Collected's.
  const valueEnd = { i: points.length - 1, v: points[points.length - 1]?.value ?? 0 };
  const lastCollectedIndex = points.map((p) => p.collected !== null).lastIndexOf(true);
  const collectedEnd = { i: lastCollectedIndex, v: points[lastCollectedIndex]?.collected ?? 0 };
  const endsCollide =
    Math.abs(x(valueEnd.i) - x(collectedEnd.i)) < 60 && Math.abs(y(valueEnd.v) - y(collectedEnd.v)) < 18;

  // Show every month label when there is room, otherwise every other one
  const labelEvery = width / Math.max(1, points.length) < 44 ? 2 : 1;

  const pick = (clientX: number) => {
    const rect = node.current?.getBoundingClientRect();
    if (!rect || points.length === 0) return;
    const px = clientX - rect.left;
    let best = 0;
    points.forEach((_, i) => {
      if (Math.abs(x(i) - px) < Math.abs(x(best) - px)) best = i;
    });
    setActive(best);
  };

  const activePoint = active !== null ? points[active] : null;
  const tooltipLeft = active !== null ? Math.min(Math.max(x(active) + 12, 8), width - 196) : 0;
  const flipTooltip = active !== null && x(active) + 12 + 188 > width;

  return (
    <div ref={ref} className="viz relative select-none">
      {width > 0 && (
        <div
          tabIndex={0}
          role="group"
          aria-label="Booking value and money collected by month. Use the left and right arrow keys to read each month."
          onPointerMove={(e) => pick(e.clientX)}
          onPointerLeave={() => setActive(null)}
          onFocus={() => setActive(nowIndex >= 0 ? nowIndex : points.length - 1)}
          onBlur={() => setActive(null)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight') {
              e.preventDefault();
              setActive((a) => Math.min(points.length - 1, (a ?? -1) + 1));
            } else if (e.key === 'ArrowLeft') {
              e.preventDefault();
              setActive((a) => Math.max(0, (a ?? points.length) - 1));
            } else if (e.key === 'Escape') {
              setActive(null);
            }
          }}
          className="rounded-md outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--surface-card)]"
        >
          <svg width={width} height={height} aria-hidden="true" className="block overflow-visible">
            {/* Grid and y-axis */}
            {ticks.map((t) => (
              <g key={t}>
                <line x1={LEFT} x2={width - RIGHT} y1={y(t)} y2={y(t)} stroke="var(--viz-grid)" strokeWidth={1} />
                <text
                  x={LEFT - 10}
                  y={y(t)}
                  dy="0.32em"
                  textAnchor="end"
                  className="fill-gray-500 dark:fill-gray-400 text-[11px] tabular-nums"
                >
                  {formatPesoCompact(t)}
                </text>
              </g>
            ))}

            {/* Month labels */}
            {points.map((p, i) =>
              i % labelEvery === 0 || i === points.length - 1 ? (
                <text
                  key={p.month}
                  x={x(i)}
                  y={TOP + PLOT_HEIGHT + 20}
                  textAnchor="middle"
                  className={`text-[11px] ${
                    p.month === thisMonth ? 'fill-gray-900 dark:fill-gray-100 font-medium' : 'fill-gray-500 dark:fill-gray-400'
                  }`}
                >
                  {p.label}
                </text>
              ) : null
            )}

            {/* Months already booked ahead: a quiet band, so no line runs through this month's values */}
            {hasFuture && nowIndex >= 0 && (
              <g>
                <rect
                  x={(x(nowIndex) + x(nowIndex + 1)) / 2}
                  y={TOP}
                  width={width - RIGHT + 24 - (x(nowIndex) + x(nowIndex + 1)) / 2}
                  height={PLOT_HEIGHT}
                  fill="var(--viz-ahead)"
                />
                <text
                  x={(x(nowIndex) + x(nowIndex + 1)) / 2 + 8}
                  y={TOP + 14}
                  className="fill-gray-600 dark:fill-gray-300 text-[11px]"
                >
                  Booked ahead
                </text>
              </g>
            )}

            {/* Crosshair */}
            {active !== null && (
              <line
                x1={x(active)}
                x2={x(active)}
                y1={TOP}
                y2={TOP + PLOT_HEIGHT}
                stroke="var(--viz-ref)"
                strokeWidth={1}
              />
            )}

            {/* Lines */}
            {SERIES.map((s) => (
              <path
                key={s.key}
                d={pathFor(s.key)}
                fill="none"
                stroke={s.color}
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            ))}

            {/* End dots and values */}
            {[
              { end: valueEnd, color: SERIES[0].color, show: !endsCollide },
              { end: collectedEnd, color: SERIES[1].color, show: true },
            ].map(({ end, color, show }, n) =>
              end.i >= 0 ? (
                <g key={n}>
                  <circle cx={x(end.i)} cy={y(end.v)} r={4} fill={color} stroke="var(--viz-surface)" strokeWidth={2} />
                  {show && (
                    <text
                      x={x(end.i) + 10}
                      y={y(end.v)}
                      dy="0.32em"
                      stroke="var(--viz-surface)"
                      strokeWidth={4}
                      strokeLinejoin="round"
                      paintOrder="stroke"
                      className="fill-gray-900 dark:fill-gray-100 text-[12px] font-medium tabular-nums"
                    >
                      {formatPesoCompact(end.v)}
                    </text>
                  )}
                </g>
              ) : null
            )}

            {/* Hover dots */}
            {activePoint &&
              SERIES.map((s) => {
                const v = s.key === 'value' ? activePoint.value : activePoint.collected;
                if (v === null) return null;
                return (
                  <circle
                    key={s.key}
                    cx={x(active!)}
                    cy={y(v)}
                    r={4.5}
                    fill={s.color}
                    stroke="var(--viz-surface)"
                    strokeWidth={2}
                  />
                );
              })}
          </svg>

          {activePoint && (
            <div
              className="pointer-events-none absolute top-2 z-10 w-[188px] rounded-md border border-gray-200 dark:border-gray-700 bg-[var(--surface-card)] px-3 py-2.5 shadow-[0_4px_16px_rgba(15,23,42,0.08)] text-sm"
              style={{ left: flipTooltip ? Math.max(8, x(active!) - 200) : tooltipLeft }}
            >
              <p className="text-xs text-gray-600 dark:text-gray-300">
                {monthLabel(activePoint.month, true)}
                {activePoint.isFuture ? ' · booked ahead' : ''}
              </p>
              <ul className="mt-1.5 space-y-1">
                {SERIES.map((s) => {
                  const v = s.key === 'value' ? activePoint.value : activePoint.collected;
                  return (
                    <li key={s.key} className="flex items-center gap-2">
                      <span aria-hidden="true" className="inline-block h-0.5 w-3 shrink-0 rounded-full" style={{ background: s.color }} />
                      <span className="font-semibold text-gray-900 dark:text-gray-100 tabular-nums">
                        {v === null ? '—' : formatCurrency(v)}
                      </span>
                      <span className="text-xs text-gray-600 dark:text-gray-300">{s.name}</span>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          <p className="sr-only" aria-live="polite">
            {activePoint
              ? `${monthLabel(activePoint.month, true)}: booking value ${formatCurrency(activePoint.value)}, collected ${
                  activePoint.collected === null ? 'not yet' : formatCurrency(activePoint.collected)
                }`
              : ''}
          </p>
        </div>
      )}
      {width === 0 && <div style={{ height }} />}
    </div>
  );
}

export function ChartLegend() {
  return (
    <ul className="viz flex flex-wrap gap-x-5 gap-y-1 text-sm text-gray-600 dark:text-gray-300">
      {SERIES.map((s) => (
        <li key={s.key} className="flex items-center gap-2">
          <span aria-hidden="true" className="inline-block h-0.5 w-4 shrink-0 rounded-full" style={{ background: s.color }} />
          {s.name}
        </li>
      ))}
    </ul>
  );
}
