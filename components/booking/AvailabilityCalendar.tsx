'use client';

import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { SkeletonBox } from '@/components/ui/Skeleton';

type Availability = Record<string, string[]>;

interface AvailabilityCalendarProps {
  villaId: string;
  /**
   * single: pick one event date (a date is selectable while either half is free)
   * range:  pick check-in, then check-out (nights must be fully free)
   * view:   read-only
   */
  mode?: 'single' | 'range' | 'view';
  value?: string;
  rangeEnd?: string;
  onSelect?: (date: string) => void;
  onSelectRange?: (checkIn: string, checkOut: string) => void;
  /** Each month's booked slots, so the form can check conflicts for any month the guest browses */
  onAvailability?: (monthAvailability: Availability) => void;
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function toKey(y: number, m: number, d: number) {
  return `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
function todayKey() {
  const t = new Date();
  return toKey(t.getFullYear(), t.getMonth(), t.getDate());
}
function fromKey(key: string) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

/** Daytime taken = top half shaded, evening taken = bottom half shaded, both = whole day. */
function shading(slots: string[]): string | undefined {
  const day = slots.includes('day');
  const evening = slots.includes('evening');
  if (day && evening) return undefined;
  if (day) return 'linear-gradient(to bottom, var(--booked-fill) 50%, transparent 50%)';
  if (evening) return 'linear-gradient(to top, var(--booked-fill) 50%, transparent 50%)';
  return undefined;
}

export default function AvailabilityCalendar({
  villaId,
  mode = 'view',
  value,
  rangeEnd,
  onSelect,
  onSelectRange,
  onAvailability,
}: AvailabilityCalendarProps) {
  const initial = value ? fromKey(value) : new Date();
  const [cursor, setCursor] = useState(new Date(initial.getFullYear(), initial.getMonth(), 1));
  const [availability, setAvailability] = useState<Availability>({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [pendingCheckIn, setPendingCheckIn] = useState<string | null>(null);

  const year = cursor.getFullYear();
  const month = cursor.getMonth();
  const today = todayKey();
  const isCurrentMonthOrEarlier =
    year < new Date().getFullYear() ||
    (year === new Date().getFullYear() && month <= new Date().getMonth());

  useEffect(() => {
    let cancelled = false;
    async function fetchAvailability() {
      setLoading(true);
      setLoadError(false);
      try {
        const res = await fetch(`/api/villas/${villaId}/availability?year=${year}&month=${month + 1}`);
        const data = await res.json();
        if (!res.ok) throw new Error();
        if (cancelled) return;
        const monthMap: Availability = data.availability || {};
        setAvailability(monthMap);
        onAvailability?.(monthMap);
      } catch {
        if (!cancelled) setLoadError(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    if (villaId) fetchAvailability();
    return () => {
      cancelled = true;
    };
    // onAvailability is a callback from the parent; re-running on its identity would refetch
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [villaId, year, month]);

  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const firstDayIndex = new Date(year, month, 1).getDay();

  const handlePick = (key: string) => {
    if (mode === 'single') {
      onSelect?.(key);
      return;
    }
    if (mode === 'range') {
      if (!pendingCheckIn || key <= pendingCheckIn) {
        setPendingCheckIn(key);
        onSelectRange?.(key, '');
        return;
      }
      // Every night from check-in up to (not including) check-out must be free
      const nights: string[] = [];
      for (let d = fromKey(pendingCheckIn); toKey(d.getFullYear(), d.getMonth(), d.getDate()) < key; d.setDate(d.getDate() + 1)) {
        nights.push(toKey(d.getFullYear(), d.getMonth(), d.getDate()));
      }
      if (nights.some((n) => (availability[n] || []).length > 0)) {
        setPendingCheckIn(key);
        onSelectRange?.(key, '');
        return;
      }
      onSelectRange?.(pendingCheckIn, key);
      setPendingCheckIn(null);
    }
  };

  const interactive = mode !== 'view';
  const checkIn = mode === 'range' ? pendingCheckIn || value : value;
  const checkOut = mode === 'range' && !pendingCheckIn ? rangeEnd : undefined;

  return (
    <div className="space-y-4 w-full">
      <div className="flex items-center justify-between">
        <p className="font-medium text-gray-900 dark:text-gray-100 text-base" aria-live="polite">
          {MONTH_NAMES[month]} {year}
        </p>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setCursor(new Date(year, month - 1, 1))}
            disabled={isCurrentMonthOrEarlier}
            aria-label="Previous month"
            className="p-2 rounded-full text-gray-900 dark:text-gray-100 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors disabled:opacity-30 disabled:hover:bg-transparent"
          >
            <ChevronLeft className="w-5 h-5" strokeWidth={1.5} />
          </button>
          <button
            type="button"
            onClick={() => setCursor(new Date(year, month + 1, 1))}
            aria-label="Next month"
            className="p-2 rounded-full text-gray-900 dark:text-gray-100 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
          >
            <ChevronRight className="w-5 h-5" strokeWidth={1.5} />
          </button>
        </div>
      </div>

      {mode === 'range' && (
        <p className="text-sm text-gray-600 dark:text-gray-300">
          {pendingCheckIn ? 'Now pick your check-out date' : 'Pick your check-in date'}
        </p>
      )}

      <div className="grid grid-cols-7 text-center text-xs text-gray-600 dark:text-gray-300" aria-hidden="true">
        {WEEKDAYS.map((day) => (
          <div key={day}>{day}</div>
        ))}
      </div>

      {loading ? (
        <div className="grid grid-cols-7 gap-1" aria-busy="true">
          {Array.from({ length: 35 }).map((_, i) => (
            <SkeletonBox key={i} className="aspect-square w-full rounded-md" />
          ))}
        </div>
      ) : loadError ? (
        <p className="text-sm text-red-600 dark:text-red-400 py-6">
          We couldn&apos;t load the booked dates. Check your connection and try another month.
        </p>
      ) : (
        <div className="grid grid-cols-7 gap-1" role="group" aria-label={`${MONTH_NAMES[month]} ${year}`}>
          {Array.from({ length: firstDayIndex }).map((_, i) => (
            <div key={`empty-${i}`} className="aspect-square" />
          ))}

          {Array.from({ length: daysInMonth }).map((_, i) => {
            const dayNum = i + 1;
            const key = toKey(year, month, dayNum);
            const slots = availability[key] || [];
            const dayTaken = slots.includes('day');
            const eveningTaken = slots.includes('evening');
            const full = dayTaken && eveningTaken;
            const isPast = key < today;

            // Range mode: a night with any booking can't be a check-in
            const selectable =
              interactive &&
              !isPast &&
              (mode === 'range' ? (pendingCheckIn && key > pendingCheckIn ? true : slots.length === 0) : !full);

            const isSelected = key === checkIn || key === checkOut;
            const inRange = Boolean(checkIn && checkOut && key > checkIn && key < checkOut);

            const status = full
              ? 'fully booked'
              : dayTaken
              ? 'daytime booked, evening open'
              : eveningTaken
              ? 'evening booked, daytime open'
              : 'open';
            const label = `${fromKey(key).toLocaleDateString('en-PH', { weekday: 'long', day: 'numeric', month: 'long' })}, ${isPast ? 'past' : status}`;

            const base =
              'relative aspect-square flex items-center justify-center rounded-md text-sm transition-colors';
            const look = isSelected
              ? 'bg-emerald-600 text-white font-medium'
              : inRange
              ? 'bg-emerald-600/10 text-gray-900 dark:text-gray-100'
              : full
              ? 'text-gray-400 line-through decoration-gray-400 bg-[var(--booked-fill)]'
              : isPast
              ? 'text-gray-300 dark:text-gray-600'
              : 'text-gray-900 dark:text-gray-100';

            const style = !isSelected && !inRange && !full ? { backgroundImage: shading(slots) } : undefined;

            return interactive ? (
              <button
                key={key}
                type="button"
                disabled={!selectable}
                aria-label={label}
                aria-pressed={isSelected}
                onClick={() => handlePick(key)}
                style={style}
                className={`${base} ${look} ${
                  selectable && !isSelected ? 'hover:ring-1 hover:ring-gray-400 dark:hover:ring-gray-500' : ''
                } disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--accent)]`}
              >
                {dayNum}
                {key === today && !isSelected && (
                  <span className="absolute bottom-1 h-1 w-1 rounded-full bg-gray-500" aria-hidden="true" />
                )}
              </button>
            ) : (
              <div key={key} aria-label={label} style={style} className={`${base} ${look}`}>
                {dayNum}
              </div>
            );
          })}
        </div>
      )}

      <ul className="flex flex-wrap gap-x-4 gap-y-2 text-xs text-gray-600 dark:text-gray-300">
        <li className="flex items-center gap-2">
          <span className="h-3.5 w-3.5 rounded-sm border border-gray-300 dark:border-gray-600" />
          Open
        </li>
        <li className="flex items-center gap-2">
          <span
            className="h-3.5 w-3.5 rounded-sm border border-gray-300 dark:border-gray-600"
            style={{ backgroundImage: shading(['day']) }}
          />
          Daytime taken
        </li>
        <li className="flex items-center gap-2">
          <span
            className="h-3.5 w-3.5 rounded-sm border border-gray-300 dark:border-gray-600"
            style={{ backgroundImage: shading(['evening']) }}
          />
          Evening taken
        </li>
        <li className="flex items-center gap-2">
          <span className="h-3.5 w-3.5 rounded-sm bg-[var(--booked-fill)]" />
          Fully booked
        </li>
      </ul>
    </div>
  );
}
