'use client';

import { Check } from 'lucide-react';
import Link from 'next/link';
import { useApi } from '@/lib/api';
import { Card, cx } from './ui';

interface Journey {
  steps: { key: string; stage: string; title: string; done: boolean; href: string; count: number }[];
  done: number;
}

/** The path from shortlist to submitted application, with the next step called out. */
export function JourneyCard() {
  const { data } = useApi<Journey>('/me/journey');
  if (!data?.steps.length) return null;
  const next = data.steps.find((s) => !s.done);
  return (
    <Card className="p-6" data-tour="dashboard-journey">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-[15px] font-semibold">Your path to applying</h2>
        <span className="text-sm tabular-nums text-ink-mute">{data.done} of {data.steps.length} done</span>
      </div>
      <ol className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-7">
        {data.steps.map((s, i) => (
          <li key={s.key}>
            <Link
              href={s.href}
              className={cx(
                'flex h-full flex-col gap-2 rounded-2xl border p-3 text-sm transition-colors',
                s.done ? 'border-emerald-100 bg-emerald-50/50' : s === next ? 'border-brand-300 bg-brand-25 hover:bg-brand-50' : 'border-line-soft hover:border-line',
              )}
            >
              <span className="flex items-center justify-between text-xs text-ink-mute">
                {s.stage}
                <span className={cx('grid h-5 w-5 place-items-center rounded-full text-[11px] font-semibold', s.done ? 'bg-emerald-500 text-white' : 'bg-white text-ink-mute ring-1 ring-line')}>
                  {s.done ? <Check className="h-3 w-3" /> : i + 1}
                </span>
              </span>
              <span className={cx('leading-snug', s === next ? 'font-medium text-brand-800' : 'text-ink-soft')}>{s.title}</span>
            </Link>
          </li>
        ))}
      </ol>
    </Card>
  );
}
