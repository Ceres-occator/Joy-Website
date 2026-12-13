'use client';

import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import type { InsightsPayload } from '@/utils/insights';
import InsightsView from '@/components/admin/insights/InsightsView';
import { SkeletonBox } from '@/components/ui/Skeleton';

export default function InsightsPage() {
  const [payload, setPayload] = useState<InsightsPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/insights');
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Insights could not be loaded.');
      setPayload(data as InsightsPayload);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Insights could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Initial load once on mount; Try again calls the same function
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  if (loading && !payload) {
    return (
      <section className="max-w-6xl mx-auto space-y-6 font-sans" aria-busy="true">
        <SkeletonBox className="h-9 w-48" />
        <SkeletonBox className="h-24 w-full" />
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
          <SkeletonBox className="h-80 w-full" />
          <SkeletonBox className="h-80 w-full" />
        </div>
      </section>
    );
  }

  if (error || !payload) {
    return (
      <section className="max-w-xl mx-auto py-16 space-y-4 font-sans text-center">
        <h2 className="text-xl font-semibold text-gray-900 dark:text-gray-100">Insights didn&apos;t load</h2>
        <p className="text-sm text-gray-600 dark:text-gray-300">
          {error || 'Something went wrong while loading the numbers.'}
        </p>
        <button
          type="button"
          onClick={load}
          className="neu-btn inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium"
        >
          <RefreshCw className="w-4 h-4" strokeWidth={1.75} /> Try again
        </button>
      </section>
    );
  }

  return <InsightsView payload={payload} />;
}
