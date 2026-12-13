'use client';

import { Check } from 'lucide-react';

const ALL_STEPS = ['Date', 'Details', 'Review', 'Pay'] as const;

type BookingStepsProps = {
  /** 1-based index of the current step */
  current: number;
  /** Walk-in bookings are paid in person, so they stop at Review */
  includePay?: boolean;
  /** Called when a finished or reachable step is clicked; omit to make the steps read-only */
  onStepClick?: (step: number) => void;
  canGoTo?: (step: number) => boolean;
};

/** One progress bar for the whole booking, shared by the booking form and the payment page. */
export default function BookingSteps({
  current,
  includePay = true,
  onStepClick,
  canGoTo = () => true,
}: BookingStepsProps) {
  const steps = includePay ? ALL_STEPS : ALL_STEPS.slice(0, 3);

  // Labels for the other steps appear only when the bar itself is wide enough (container query),
  // so the narrow booking sidebar shows just the current step's name.
  return (
    <div className="@container">
    <ol className="flex items-center" aria-label="Booking progress">
      {steps.map((title, idx) => {
        const num = idx + 1;
        const isActive = current === num;
        const isDone = current > num;
        const clickable = Boolean(onStepClick) && !isActive && canGoTo(num);
        const Marker = (
          <>
            <span
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold transition-colors ${
                isActive
                  ? 'bg-emerald-600 text-white'
                  : isDone
                  ? 'bg-emerald-600/10 text-emerald-700'
                  : 'bg-gray-100 text-gray-600 dark:text-gray-300'
              }`}
            >
              {isDone ? <Check className="w-4 h-4" strokeWidth={2} /> : num}
            </span>
            <span
              className={`text-sm whitespace-nowrap ${
                isActive
                  ? 'font-medium text-gray-900 dark:text-gray-100'
                  : 'hidden @md:inline text-gray-600 dark:text-gray-300'
              }`}
            >
              {title}
            </span>
          </>
        );

        return (
          <li
            key={title}
            aria-current={isActive ? 'step' : undefined}
            className={`flex items-center ${idx < steps.length - 1 ? 'flex-1' : ''}`}
          >
            {clickable ? (
              <button
                type="button"
                onClick={() => onStepClick?.(num)}
                className="flex items-center gap-2 rounded-md hover:text-gray-900"
              >
                {Marker}
              </button>
            ) : (
              <span className="flex items-center gap-2">{Marker}</span>
            )}
            {idx < steps.length - 1 && (
              <span
                aria-hidden="true"
                className={`mx-2 h-px min-w-3 flex-1 ${isDone ? 'bg-emerald-600' : 'bg-gray-200 dark:bg-gray-800'}`}
              />
            )}
          </li>
        );
      })}
    </ol>
    </div>
  );
}
