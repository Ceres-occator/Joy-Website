'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Calendar, Home } from 'lucide-react';
import { formatCurrency, formatEventDate } from '@/utils/formatters';
import {
  computeInsights,
  MIN_MONTHS_FOR_COMPARISON,
  PERIOD_OPTIONS,
  type AttentionItem,
  type CountRow,
  type Figure,
  type InsightsPayload,
  type PeriodKey,
} from '@/utils/insights';
import MoneyChart, { ChartLegend } from '@/components/admin/insights/MoneyChart';
import SlotMark, { type SlotHalf } from '@/components/booking/SlotMark';

function deltaText(f: Figure, compareLabel: string, money: boolean): string | null {
  if (f.previous === null) return null;
  const diff = f.current - f.previous;
  if (Math.abs(diff) < 0.5) return `Same as ${compareLabel}`;
  const amount = money ? formatCurrency(Math.abs(diff)) : String(Math.abs(diff));
  return `${diff > 0 ? '+' : '−'}${amount} vs ${compareLabel}`;
}

/** 2×2 on phones, one row on desktop, hairlines between cells */
const FIGURE_BORDERS = ['', 'border-l', 'border-t lg:border-t-0 lg:border-l', 'border-t border-l lg:border-t-0'];

const PERIOD_PHRASE: Record<PeriodKey, string> = {
  month: 'this month',
  '3m': 'in the last 3 months',
  '12m': 'in the last 12 months',
  all: 'so far',
};

const selectClass =
  'text-sm font-medium text-gray-800 dark:text-gray-100 bg-transparent outline-none cursor-pointer pr-1';

export default function InsightsView({ payload }: { payload: InsightsPayload }) {
  const [villaId, setVillaId] = useState('all');
  const [period, setPeriod] = useState<PeriodKey>('month');
  const [showTable, setShowTable] = useState(false);

  const insights = useMemo(
    () => computeInsights(payload, { villaId, period, today: new Date() }),
    [payload, villaId, period]
  );

  const periodPhrase = PERIOD_PHRASE[period];
  const allVillas = payload.villas.length === 2 ? 'both villas' : 'all villas';
  const villaLabel =
    villaId === 'all' ? allVillas : payload.villas.find((v) => v.id === villaId)?.name || 'this villa';

  const { figures, compareLabel, showComparison, attention } = insights;
  const figureRows: { label: string; figure: Figure; money: boolean; note: string }[] = [
    { label: 'Booking value', figure: figures.value, money: true, note: `Events ${periodPhrase}` },
    { label: 'Collected', figure: figures.collected, money: true, note: 'Verified money received' },
    { label: 'Still owed', figure: figures.owed, money: true, note: 'On bookings still to come' },
    { label: 'Bookings', figure: figures.bookings, money: false, note: 'Events and stays in the period' },
  ];

  return (
    <section className="max-w-6xl mx-auto space-y-6 pb-12 font-sans animate-fadeIn">
      {/* Header and filters */}
      <div className="space-y-4">
        <div className="space-y-1">
          <h2 className="text-2xl sm:text-3xl font-semibold text-gray-900 dark:text-gray-100">Insights</h2>
          <p className="text-sm text-gray-600 dark:text-gray-300">
            Money and bookings for {villaLabel}. Only payments your team has verified count as collected.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center neu-inset px-3 py-2">
            <Calendar className="w-4 h-4 text-gray-500 dark:text-gray-400 mr-2" strokeWidth={1.75} aria-hidden="true" />
            <span className="sr-only">Period</span>
            <select value={period} onChange={(e) => setPeriod(e.target.value as PeriodKey)} className={selectClass}>
              {PERIOD_OPTIONS.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center neu-inset px-3 py-2">
            <Home className="w-4 h-4 text-gray-500 dark:text-gray-400 mr-2" strokeWidth={1.75} aria-hidden="true" />
            <span className="sr-only">Villa</span>
            <select value={villaId} onChange={(e) => setVillaId(e.target.value)} className={selectClass}>
              <option value="all">{allVillas.charAt(0).toUpperCase() + allVillas.slice(1)}</option>
              {payload.villas.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {!insights.hasData && (
        <p className="neu-inset p-4 text-sm text-gray-700 dark:text-gray-200">
          No bookings yet for {villaLabel}. The numbers fill in as bookings come in.
        </p>
      )}

      {/* Headline figures: one strip, not four cards */}
      <div className="neu-card">
        <dl className="grid grid-cols-2 lg:grid-cols-4">
          {figureRows.map((row, idx) => {
            const delta = deltaText(row.figure, compareLabel, row.money);
            return (
              <div key={row.label} className={`space-y-1 min-w-0 p-5 sm:p-6 border-gray-200 dark:border-gray-800 ${FIGURE_BORDERS[idx]}`}>
                <dt className="text-sm text-gray-600 dark:text-gray-300">{row.label}</dt>
                <dd className="text-2xl sm:text-3xl font-semibold text-gray-900 dark:text-gray-100 truncate">
                  {row.money ? formatCurrency(row.figure.current) : row.figure.current}
                </dd>
                <dd className="text-xs text-gray-600 dark:text-gray-300">{delta || row.note}</dd>
              </div>
            );
          })}
        </dl>
        {period !== 'all' && !showComparison && insights.hasData && (
          <p className="border-t border-gray-200 dark:border-gray-800 px-5 sm:px-6 py-3 text-xs text-gray-600 dark:text-gray-300">
            Comparisons with earlier months start once there are {MIN_MONTHS_FOR_COMPARISON} months of bookings (
            {insights.monthsOfHistory} so far).
          </p>
        )}
      </div>

      {/* Chart and the things to act on */}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px] items-start">
        <div className="space-y-6 min-w-0">
          <div className="neu-card p-5 sm:p-6 space-y-5 min-w-0">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">Money by month</h3>
                <p className="text-sm text-gray-600 dark:text-gray-300 max-w-[60ch]">
                  Booking value by the month of the event, including months already booked ahead. Collected by the month
                  the money arrived.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowTable((s) => !s)}
                className="neu-btn px-3 py-2 text-sm font-medium shrink-0"
                aria-pressed={showTable}
              >
                {showTable ? 'Show chart' : 'Show table'}
              </button>
            </div>
            {!showTable && <ChartLegend />}
            <MoneyChart points={insights.chart} thisMonth={insights.thisMonth} showTable={showTable} />
            {insights.chart.length < 3 && insights.hasData && (
              <p className="text-xs text-gray-600 dark:text-gray-300">
                The chart covers the months since your first booking and grows a month at a time.
              </p>
            )}
          </div>

          <div className="neu-card p-5 sm:p-6 space-y-5">
            <div className="space-y-1">
              <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">
                Booked in the next {insights.occupancyDays} days
              </h3>
              <p className="text-sm text-gray-600 dark:text-gray-300">
                Share of daytime and evening slots already taken, counted the way the booking calendar counts them.
              </p>
            </div>
            <ul className="space-y-5">
              {insights.occupancy.map((o) => {
                const pct = o.total ? Math.round((o.booked / o.total) * 100) : 0;
                return (
                  <li key={o.villaId} className="space-y-2">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="text-sm font-medium text-gray-900 dark:text-gray-100">{o.villaName}</span>
                      <span className="text-sm font-semibold text-gray-900 dark:text-gray-100">{pct}%</span>
                    </div>
                    <div
                      className="viz h-2 rounded-full bg-[var(--viz-track)] overflow-hidden"
                      role="img"
                      aria-label={`${o.villaName}: ${o.booked} of ${o.total} slots booked`}
                    >
                      <div
                        className="h-full rounded-full bg-[var(--viz-collected)]"
                        style={{ width: `${Math.min(100, pct)}%` }}
                      />
                    </div>
                    <p className="text-xs text-gray-600 dark:text-gray-300">
                      {o.booked} of {o.total} slots · {o.day} daytime, {o.evening} evening
                    </p>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>

        <div className="neu-card p-5 sm:p-6 space-y-6">
          <div className="flex items-baseline justify-between gap-3">
            <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">Needs attention</h3>
            <span className="text-xs text-gray-600 dark:text-gray-300">Right now</span>
          </div>
          <AttentionGroup title="Payments to check" items={attention.waitingPayments} dateLabel="Sent" />
          <AttentionGroup title="Balances due in the next 7 days" items={attention.balancesDue} dateLabel="Event" />
          <AttentionGroup title="Catering not yet paid up" items={attention.cateringShort} dateLabel="Event" />
          <Link
            href="/admin/bookings"
            className="inline-flex items-center gap-2 text-sm font-medium text-emerald-700 hover:underline underline-offset-4"
          >
            Open bookings <ArrowRight className="w-4 h-4" strokeWidth={1.75} />
          </Link>
        </div>
      </div>

      {/* Booking habits, full width */}
      <div className="neu-card p-5 sm:p-6 space-y-6">
        <div className="space-y-1">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">How guests book</h3>
          <p className="text-sm text-gray-600 dark:text-gray-300">Events and stays {periodPhrase}.</p>
        </div>

        <dl className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-x-6 gap-y-4">
          <Fact label="Average booking" value={insights.facts.averageValue === null ? '—' : formatCurrency(insights.facts.averageValue)} />
          <Fact label="Average group" value={insights.facts.averageGroup === null ? '—' : `${insights.facts.averageGroup} guests`} />
          <Fact
            label="Booked ahead"
            value={insights.facts.medianLeadDays === null ? '—' : `${insights.facts.medianLeadDays} days`}
            hint="Typical days between booking and the event"
          />
          <Fact label="Returning guests" value={String(insights.facts.returningGuests)} hint="Matched by phone number" />
          <Fact
            label="Cancellations"
            value={String(insights.facts.cancellations)}
            hint={insights.facts.forfeited > 0 ? `${formatCurrency(insights.facts.forfeited)} forfeited` : undefined}
          />
        </dl>

        <div className="grid gap-8 md:grid-cols-3 border-t border-gray-200 dark:border-gray-800 pt-6">
          <CountList title="Time of day" rows={insights.timeOfDay} withSlotMark />
          <CountList title="Package" rows={insights.packages} />

          <div className="space-y-3">
            <h4 className="text-sm font-medium text-gray-900 dark:text-gray-100">How they paid</h4>
            {insights.channels.length === 0 ? (
              <p className="text-sm text-gray-600 dark:text-gray-300">No verified payments in this period.</p>
            ) : (
              <BarList
                rows={insights.channels.map((c) => ({ key: c.label, label: c.label, value: c.amount, display: formatCurrency(c.amount) }))}
              />
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

function AttentionGroup({ title, items, dateLabel }: { title: string; items: AttentionItem[]; dateLabel: string }) {
  const shown = items.slice(0, 4);
  const total = items.reduce((s, i) => s + i.amount, 0);
  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between gap-3">
        <h4 className="min-w-0 text-sm font-medium text-gray-900 dark:text-gray-100">{title}</h4>
        <span className="shrink-0 whitespace-nowrap text-sm text-gray-600 dark:text-gray-300 tabular-nums">
          {items.length ? `${items.length} · ${formatCurrency(total)}` : '0'}
        </span>
      </div>
      {items.length === 0 ? (
        <p className="text-sm text-gray-600 dark:text-gray-300">Nothing waiting.</p>
      ) : (
        <ul className="divide-y divide-gray-200 dark:divide-gray-800 border-y border-gray-200 dark:border-gray-800">
          {shown.map((item, idx) => (
            <li key={`${item.bookingId}-${idx}`} className="py-2.5 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm text-gray-900 dark:text-gray-100 truncate">{item.guestName}</p>
                <p className="text-xs text-gray-600 dark:text-gray-300 truncate">
                  {dateLabel} {formatEventDate(item.date)}
                  {item.villaName ? ` · ${item.villaName}` : ''}
                </p>
              </div>
              <span className="text-sm font-medium text-gray-900 dark:text-gray-100 tabular-nums shrink-0">
                {formatCurrency(item.amount)}
              </span>
            </li>
          ))}
        </ul>
      )}
      {items.length > shown.length && (
        <p className="text-xs text-gray-600 dark:text-gray-300">and {items.length - shown.length} more</p>
      )}
    </div>
  );
}

function Fact({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="space-y-0.5 min-w-0">
      <dt className="text-xs text-gray-600 dark:text-gray-300">{label}</dt>
      <dd className="text-lg font-semibold text-gray-900 dark:text-gray-100">{value}</dd>
      {hint && <dd className="text-xs text-gray-600 dark:text-gray-300">{hint}</dd>}
    </div>
  );
}

function CountList({ title, rows, withSlotMark = false }: { title: string; rows: CountRow[]; withSlotMark?: boolean }) {
  const total = rows.reduce((s, r) => s + r.count, 0);
  return (
    <div className="space-y-3">
      <h4 className="min-w-0 text-sm font-medium text-gray-900 dark:text-gray-100">{title}</h4>
      {total === 0 ? (
        <p className="text-sm text-gray-600 dark:text-gray-300">No bookings in this period.</p>
      ) : (
        <BarList
          rows={rows.map((r) => ({
            key: r.key,
            label: r.label,
            value: r.count,
            display: `${r.count} · ${Math.round((r.count / total) * 100)}%`,
            mark: withSlotMark ? (r.key as SlotHalf) : undefined,
          }))}
        />
      )}
    </div>
  );
}

/** A ranked list with thin bars: one series, one colour; the numbers are printed, the bars only show proportion */
function BarList({
  rows,
}: {
  rows: { key: string; label: string; value: number; display: string; mark?: SlotHalf }[];
}) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="viz space-y-3">
      {rows.map((r) => (
        <li key={r.key} className="space-y-1.5">
          <div className="flex items-center justify-between gap-3 text-sm">
            <span className="flex items-center gap-2 text-gray-800 dark:text-gray-100 min-w-0">
              {r.mark && <SlotMark half={r.mark} tone="ink" />}
              <span className="truncate">{r.label}</span>
            </span>
            <span className="text-gray-900 dark:text-gray-100 tabular-nums shrink-0">{r.display}</span>
          </div>
          <div className="h-1 rounded-full bg-[var(--viz-track)]" aria-hidden="true">
            <div
              className="h-full rounded-full bg-[var(--viz-bar)]"
              style={{ width: `${(Math.max(0, r.value) / max) * 100}%` }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}
