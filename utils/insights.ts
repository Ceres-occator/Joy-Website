/**
 * Business insights for the admin Insights page.
 *
 * Definitions, so every number on the page means one thing:
 * - Booking value: the total price of bookings whose event falls in the period (cancelled and rejected left out).
 * - Collected: verified money, dated by when it arrived. Verified payment records are dated by their
 *   own date. Money an admin recorded on a booking without a payment record (walk-in cash, for one)
 *   is dated to the day the booking was made. Processed refunds count as money going out.
 * - Still owed: total minus verified paid, on bookings that have not happened or been completed yet.
 * - Booked slots: the same rule the public calendar uses (pending and confirmed bookings hold a slot).
 */

export type InsightsBooking = {
  id: string;
  villaId: string;
  guestName: string;
  guestKey: string | null;
  eventDate: string;
  endDate: string | null;
  slot: string | null;
  packageOption: string | null;
  pax: number;
  total: number;
  paid: number;
  status: string;
  cateringStatus: string | null;
  cateringRequired: number;
  cateringDeadline: string | null;
  isForfeited: boolean;
  refundStatus: string | null;
  createdAt: string;
  cancelledAt: string | null;
};

export type InsightsPayment = {
  bookingId: string;
  amount: number;
  status: string;
  phase: string;
  channel: string;
  createdAt: string;
};

export type InsightsPayload = {
  villas: { id: string; name: string }[];
  bookings: InsightsBooking[];
  payments: InsightsPayment[];
  settings: { cateringRequiredAmount: number; cateringDeadlineDays: number };
};

export type PeriodKey = 'month' | '3m' | '12m' | 'all';

export const PERIOD_OPTIONS: { value: PeriodKey; label: string }[] = [
  { value: 'month', label: 'This month' },
  { value: '3m', label: 'Last 3 months' },
  { value: '12m', label: 'Last 12 months' },
  { value: 'all', label: 'All time' },
];

const COUNTS_AS_BOOKED = new Set(['pending_verification', 'confirmed', 'completed', 'cancelled_request_pending']);
const NOT_YET_HAPPENED = new Set(['pending_verification', 'confirmed', 'cancelled_request_pending']);
const HOLDS_A_SLOT = new Set(['pending_verification', 'confirmed']);
const VERIFIED_PAYMENT = new Set(['verified', 'paid']);

/** Comparisons only once there is enough history for them to mean something */
export const MIN_MONTHS_FOR_COMPARISON = 3;
const OCCUPANCY_DAYS = 60;

// ------------------------------------------------------------------ dates

const pad = (n: number) => String(n).padStart(2, '0');

export function toDateStr(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function parseDateStr(s: string): Date {
  const [y, m, d] = s.slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(s: string, n: number): string {
  const d = parseDateStr(s);
  d.setDate(d.getDate() + n);
  return toDateStr(d);
}

/** "2026-12" */
function monthOfDate(s: string): string {
  return s.slice(0, 7);
}

/** Timestamps are dated in the viewer's local time, the same calendar the team works in */
function monthOfTimestamp(iso: string): string {
  return toDateStr(new Date(iso)).slice(0, 7);
}

function dateOfTimestamp(iso: string): string {
  return toDateStr(new Date(iso));
}

export function addMonths(key: string, n: number): string {
  const [y, m] = key.split('-').map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

function monthsBetween(a: string, b: string): number {
  const [ay, am] = a.split('-').map(Number);
  const [by, bm] = b.split('-').map(Number);
  return (by - ay) * 12 + (bm - am);
}

export function monthLabel(key: string, withYear = false): string {
  const [y, m] = key.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-PH', {
    month: 'short',
    ...(withYear ? { year: 'numeric' } : {}),
  });
}

function daysBetween(a: string, b: string): number {
  return Math.round((parseDateStr(b).getTime() - parseDateStr(a).getTime()) / 86400000);
}

// ------------------------------------------------------------------ periods

type Range = { start: string; end: string } | null; // month keys, inclusive; null = all time

function periodRanges(period: PeriodKey, thisMonth: string): { current: Range; previous: Range; compareLabel: string } {
  if (period === 'all') return { current: null, previous: null, compareLabel: '' };
  const length = period === 'month' ? 1 : period === '3m' ? 3 : 12;
  const start = addMonths(thisMonth, -(length - 1));
  return {
    current: { start, end: thisMonth },
    previous: { start: addMonths(start, -length), end: addMonths(start, -1) },
    compareLabel: period === 'month' ? 'last month' : period === '3m' ? 'the 3 months before' : 'the 12 months before',
  };
}

const inRange = (key: string, r: Range) => r === null || (key >= r.start && key <= r.end);

// ------------------------------------------------------------------ money

export type CashEvent = { bookingId: string; villaId: string; amount: number; month: string; channel: string };

/** Every verified peso, dated by when it arrived; see the file header */
export function cashEvents(bookings: InsightsBooking[], payments: InsightsPayment[]): CashEvent[] {
  const byBooking = new Map<string, InsightsPayment[]>();
  payments.forEach((p) => {
    const list = byBooking.get(p.bookingId) || [];
    list.push(p);
    byBooking.set(p.bookingId, list);
  });

  const events: CashEvent[] = [];
  bookings.forEach((b) => {
    if (b.status === 'rejected') return;
    const own = byBooking.get(b.id) || [];
    let recorded = 0;
    own.forEach((p) => {
      if (p.phase === 'refund') {
        if (p.status === 'refunded') {
          events.push({ bookingId: b.id, villaId: b.villaId, amount: -p.amount, month: monthOfTimestamp(p.createdAt), channel: 'refund' });
        }
        return;
      }
      if (!VERIFIED_PAYMENT.has(p.status)) return;
      recorded += p.amount;
      events.push({ bookingId: b.id, villaId: b.villaId, amount: p.amount, month: monthOfTimestamp(p.createdAt), channel: p.channel });
    });
    const unrecorded = b.paid - recorded;
    if (unrecorded > 0.5) {
      events.push({ bookingId: b.id, villaId: b.villaId, amount: unrecorded, month: monthOfTimestamp(b.createdAt), channel: 'staff' });
    }
  });
  return events;
}

export function channelLabel(channel: string): string {
  const c = channel.toLowerCase();
  if (c === 'gcash') return 'GCash';
  if (c === 'staff') return 'Recorded by staff';
  if (c.includes('bpi')) return 'BPI';
  if (c.includes('visa') || c.includes('bank')) return 'Bank transfer';
  if (!c) return 'Other';
  return channel.charAt(0).toUpperCase() + channel.slice(1);
}

// ------------------------------------------------------------------ result

export type Figure = { current: number; previous: number | null };

export type ChartPoint = { month: string; label: string; value: number; collected: number | null; isFuture: boolean };

export type AttentionItem = { bookingId: string; guestName: string; villaName: string; date: string; amount: number; note: string };

export type CountRow = { key: string; label: string; count: number };

export type Insights = {
  hasData: boolean;
  compareLabel: string;
  showComparison: boolean;
  monthsOfHistory: number;
  figures: { value: Figure; collected: Figure; owed: Figure; bookings: Figure };
  chart: ChartPoint[];
  thisMonth: string;
  attention: {
    waitingPayments: AttentionItem[];
    balancesDue: AttentionItem[];
    cateringShort: AttentionItem[];
  };
  occupancy: { villaId: string; villaName: string; booked: number; total: number; day: number; evening: number }[];
  occupancyDays: number;
  timeOfDay: CountRow[];
  packages: CountRow[];
  channels: { label: string; amount: number }[];
  facts: {
    averageValue: number | null;
    averageGroup: number | null;
    medianLeadDays: number | null;
    returningGuests: number;
    cancellations: number;
    forfeited: number;
  };
};

export function computeInsights(
  payload: InsightsPayload,
  opts: { villaId: string; period: PeriodKey; today: Date }
): Insights {
  const todayStr = toDateStr(opts.today);
  const thisMonth = monthOfDate(todayStr);
  const villaName = new Map(payload.villas.map((v) => [v.id, v.name]));

  const scoped = payload.bookings.filter((b) => opts.villaId === 'all' || b.villaId === opts.villaId);
  const scopedIds = new Set(scoped.map((b) => b.id));
  const scopedPayments = payload.payments.filter((p) => scopedIds.has(p.bookingId));
  const cash = cashEvents(scoped, scopedPayments);

  const booked = scoped.filter((b) => COUNTS_AS_BOOKED.has(b.status));

  // How far back the history goes
  const dataMonths = [
    ...scoped.filter((b) => b.status !== 'rejected').map((b) => monthOfTimestamp(b.createdAt)),
    ...booked.map((b) => monthOfDate(b.eventDate)),
    ...cash.map((c) => c.month),
  ].filter((m) => m <= thisMonth);
  const firstMonth = dataMonths.length ? dataMonths.reduce((a, b) => (a < b ? a : b)) : thisMonth;
  const monthsOfHistory = monthsBetween(firstMonth, thisMonth) + 1;

  const { current, previous, compareLabel } = periodRanges(opts.period, thisMonth);
  const showComparison = previous !== null && monthsOfHistory >= MIN_MONTHS_FOR_COMPARISON;

  const valueIn = (r: Range) =>
    booked.filter((b) => inRange(monthOfDate(b.eventDate), r)).reduce((s, b) => s + b.total, 0);
  const countIn = (r: Range) => booked.filter((b) => inRange(monthOfDate(b.eventDate), r)).length;
  const collectedIn = (r: Range) => cash.filter((c) => inRange(c.month, r)).reduce((s, c) => s + c.amount, 0);
  const owedIn = (r: Range) =>
    scoped
      .filter((b) => NOT_YET_HAPPENED.has(b.status) && inRange(monthOfDate(b.eventDate), r))
      .reduce((s, b) => s + Math.max(0, b.total - b.paid), 0);

  const figure = (fn: (r: Range) => number): Figure => ({
    current: fn(current),
    previous: showComparison ? fn(previous) : null,
  });

  // Chart: from the first month with data (at most 12 back) to this month, plus booked months ahead (up to 3)
  const chartStart = monthsBetween(firstMonth, thisMonth) > 11 ? addMonths(thisMonth, -11) : firstMonth;
  let chartEnd = thisMonth;
  for (let i = 1; i <= 3; i++) {
    const m = addMonths(thisMonth, i);
    if (booked.some((b) => monthOfDate(b.eventDate) === m)) chartEnd = m;
  }
  const chart: ChartPoint[] = [];
  for (let m = chartStart; m <= chartEnd; m = addMonths(m, 1)) {
    const future = m > thisMonth;
    chart.push({
      month: m,
      label: monthLabel(m),
      value: booked.filter((b) => monthOfDate(b.eventDate) === m).reduce((s, b) => s + b.total, 0),
      collected: future ? null : cash.filter((c) => c.month === m).reduce((s, c) => s + c.amount, 0),
      isFuture: future,
    });
  }

  // Needs attention (not tied to the period: these are things to act on now)
  const bookingById = new Map(scoped.map((b) => [b.id, b]));
  const soon = addDays(todayStr, 7);
  const waitingPayments: AttentionItem[] = scopedPayments
    .filter((p) => p.status === 'pending' && p.phase !== 'refund')
    .map((p) => {
      const b = bookingById.get(p.bookingId)!;
      return { p, b };
    })
    .filter(({ b }) => b && b.status !== 'rejected' && b.status !== 'cancelled')
    .sort((x, y) => x.p.createdAt.localeCompare(y.p.createdAt))
    .map(({ p, b }) => ({
      bookingId: b.id,
      guestName: b.guestName,
      villaName: villaName.get(b.villaId) || '',
      date: dateOfTimestamp(p.createdAt),
      amount: p.amount,
      note: `Sent ${channelLabel(p.channel)} payment`,
    }));

  const balancesDue: AttentionItem[] = scoped
    .filter(
      (b) =>
        NOT_YET_HAPPENED.has(b.status) &&
        b.eventDate >= todayStr &&
        b.eventDate <= soon &&
        b.total - b.paid > 0.5
    )
    .sort((x, y) => x.eventDate.localeCompare(y.eventDate))
    .map((b) => ({
      bookingId: b.id,
      guestName: b.guestName,
      villaName: villaName.get(b.villaId) || '',
      date: b.eventDate,
      amount: b.total - b.paid,
      note: 'Balance still owed',
    }));

  const cateringShort: AttentionItem[] = scoped
    .filter((b) => {
      if (b.packageOption !== 'with_catering' || !NOT_YET_HAPPENED.has(b.status) || b.eventDate < todayStr) return false;
      const required = Math.max(b.cateringRequired, payload.settings.cateringRequiredAmount);
      if (b.paid >= required) return false;
      if (b.cateringStatus === 'flagged_unpaid') return true;
      const deadline = b.cateringDeadline || addDays(b.eventDate, -payload.settings.cateringDeadlineDays);
      return deadline <= soon;
    })
    .sort((x, y) => x.eventDate.localeCompare(y.eventDate))
    .map((b) => {
      const required = Math.max(b.cateringRequired, payload.settings.cateringRequiredAmount);
      return {
        bookingId: b.id,
        guestName: b.guestName,
        villaName: villaName.get(b.villaId) || '',
        date: b.eventDate,
        amount: required - b.paid,
        note: 'Short of the catering minimum',
      };
    });

  // Occupancy over the next 60 days, the same way the public calendar counts it
  const windowEnd = addDays(todayStr, OCCUPANCY_DAYS - 1);
  const villasInScope = payload.villas.filter((v) => opts.villaId === 'all' || v.id === opts.villaId);
  const occupancy = villasInScope.map((v) => {
    const taken = new Set<string>();
    scoped
      .filter((b) => b.villaId === v.id && HOLDS_A_SLOT.has(b.status))
      .forEach((b) => {
        if (b.packageOption === 'accommodation_only') {
          const end = b.endDate && b.endDate > b.eventDate ? addDays(b.endDate, -1) : b.eventDate;
          for (let d = b.eventDate; d <= end; d = addDays(d, 1)) {
            taken.add(`${d}|day`);
            taken.add(`${d}|evening`);
          }
        } else {
          taken.add(`${b.eventDate}|${b.slot === 'day' ? 'day' : 'evening'}`);
        }
      });
    const inWindow = Array.from(taken).filter((k) => {
      const d = k.split('|')[0];
      return d >= todayStr && d <= windowEnd;
    });
    return {
      villaId: v.id,
      villaName: v.name,
      booked: inWindow.length,
      total: OCCUPANCY_DAYS * 2,
      day: inWindow.filter((k) => k.endsWith('|day')).length,
      evening: inWindow.filter((k) => k.endsWith('|evening')).length,
    };
  });

  // How guests book, for bookings with events in the period
  const periodBooked = booked.filter((b) => inRange(monthOfDate(b.eventDate), current));
  const isStay = (b: InsightsBooking) => b.packageOption === 'accommodation_only';
  const timeOfDay: CountRow[] = [
    { key: 'day', label: 'Daytime events', count: periodBooked.filter((b) => !isStay(b) && b.slot === 'day').length },
    { key: 'evening', label: 'Evening events', count: periodBooked.filter((b) => !isStay(b) && b.slot !== 'day').length },
    { key: 'full', label: 'Overnight stays', count: periodBooked.filter(isStay).length },
  ];
  const packages: CountRow[] = [
    { key: 'with_catering', label: 'Venue and catering', count: periodBooked.filter((b) => b.packageOption === 'with_catering').length },
    { key: 'venue_only', label: 'Venue only', count: periodBooked.filter((b) => b.packageOption === 'venue_only').length },
    { key: 'accommodation_only', label: 'Overnight stay', count: periodBooked.filter(isStay).length },
  ];

  const channelTotals = new Map<string, number>();
  cash
    .filter((c) => c.amount > 0 && inRange(c.month, current))
    .forEach((c) => {
      const label = channelLabel(c.channel);
      channelTotals.set(label, (channelTotals.get(label) || 0) + c.amount);
    });
  const channels = Array.from(channelTotals, ([label, amount]) => ({ label, amount })).sort((a, b) => b.amount - a.amount);

  const leads = periodBooked
    .map((b) => daysBetween(dateOfTimestamp(b.createdAt), b.eventDate))
    .filter((n) => n >= 0)
    .sort((a, b) => a - b);
  const median = leads.length
    ? leads.length % 2
      ? leads[(leads.length - 1) / 2]
      : Math.round((leads[leads.length / 2 - 1] + leads[leads.length / 2]) / 2)
    : null;

  const groups = periodBooked.map((b) => b.pax).filter((n) => n > 0);

  // A returning guest booked before, any villa, any outcome except rejected
  const everyBooking = payload.bookings.filter((b) => b.status !== 'rejected');
  const returningGuests = periodBooked.filter(
    (b) => b.guestKey && everyBooking.some((o) => o.id !== b.id && o.guestKey === b.guestKey && o.createdAt < b.createdAt)
  ).length;

  const cancelled = scoped.filter((b) => b.status === 'cancelled' && inRange(monthOfDate(b.eventDate), current));

  const value = valueIn(current);
  const count = countIn(current);

  return {
    hasData: scoped.some((b) => b.status !== 'rejected'),
    compareLabel,
    showComparison,
    monthsOfHistory,
    figures: {
      value: figure(valueIn),
      collected: figure(collectedIn),
      // Past periods are settled, so a comparison here would say nothing
      owed: { current: owedIn(current), previous: null },
      bookings: figure(countIn),
    },
    chart,
    thisMonth,
    attention: { waitingPayments, balancesDue, cateringShort },
    occupancy,
    occupancyDays: OCCUPANCY_DAYS,
    timeOfDay,
    packages,
    channels,
    facts: {
      averageValue: count ? value / count : null,
      averageGroup: groups.length ? Math.round(groups.reduce((s, n) => s + n, 0) / groups.length) : null,
      medianLeadDays: median,
      returningGuests,
      cancellations: cancelled.length,
      forfeited: cancelled.filter((b) => b.isForfeited).reduce((s, b) => s + b.paid, 0),
    },
  };
}

/** ₱1,250 under 10K, then ₱12.5K and ₱1.2M */
export function formatPesoCompact(n: number): string {
  const abs = Math.abs(n);
  const sign = n < 0 ? '−' : '';
  if (abs >= 1_000_000) return `${sign}₱${trim(abs / 1_000_000)}M`;
  if (abs >= 10_000) return `${sign}₱${trim(abs / 1_000)}K`;
  return `${sign}₱${Math.round(abs).toLocaleString('en-PH')}`;
}

function trim(n: number): string {
  return n >= 100 ? String(Math.round(n)) : n.toFixed(1).replace(/\.0$/, '');
}
