/**
 * The half-day mark: a small square whose top half is the daytime (8 AM to 5 PM)
 * and bottom half the evening (6 PM to 7 AM). The calendar shades the same halves,
 * so a booking's time reads the same way everywhere it appears.
 */
export type SlotHalf = 'day' | 'evening' | 'full' | 'none';

/** Map a stored slot ('day', 'evening', 'night') or a stay to the half it covers. */
export function slotHalf(slot?: string | null, isStay = false): SlotHalf {
  if (isStay) return 'full';
  if (slot === 'day') return 'day';
  if (slot === 'evening' || slot === 'night') return 'evening';
  return 'full';
}

export function slotShading(half: SlotHalf, fill: string): string | undefined {
  if (half === 'day') return `linear-gradient(to bottom, ${fill} 50%, transparent 50%)`;
  if (half === 'evening') return `linear-gradient(to top, ${fill} 50%, transparent 50%)`;
  if (half === 'full') return `linear-gradient(${fill}, ${fill})`;
  return undefined;
}

type SlotMarkProps = {
  half: SlotHalf;
  /** accent: this booking's own time. booked: someone else's, as in the calendar. ink: a neutral label mark. */
  tone?: 'accent' | 'booked' | 'ink';
  className?: string;
};

const FILL = { accent: 'var(--accent-fill)', booked: 'var(--booked-fill)', ink: 'currentColor' } as const;
const BORDER = {
  accent: 'border-[var(--accent-fill)]',
  booked: 'border-gray-300 dark:border-gray-600',
  ink: 'border-current text-gray-500 dark:text-gray-400',
} as const;

export default function SlotMark({ half, tone = 'accent', className = '' }: SlotMarkProps) {
  const fill = FILL[tone];
  return (
    <span
      aria-hidden="true"
      className={`inline-block h-3.5 w-3.5 shrink-0 rounded-sm border ${BORDER[tone]} ${className}`}
      style={{ backgroundImage: slotShading(half, fill) }}
    />
  );
}
