'use client';

import { Bell } from 'lucide-react';
import { Card, cx, useToast } from './ui';
import { api, useApi } from '@/lib/api';

interface Prefs {
  kinds: { kind: string; label: string; body: string; optional: boolean; email: boolean }[];
}

/** Which reminders arrive by email. In-app notifications are always kept. */
export function NotificationSettings() {
  const { data, setData } = useApi<Prefs>('/me/notifications');
  const toast = useToast();
  if (!data) return null;
  const toggle = async (kind: string, on: boolean) => {
    const email = Object.fromEntries(data.kinds.filter((k) => k.optional).map((k) => [k.kind, k.kind === kind ? on : k.email]));
    setData({ kinds: data.kinds.map((k) => (k.kind === kind ? { ...k, email: on } : k)) });
    try {
      setData(await api<Prefs>('/me/notifications', { method: 'PUT', json: { email } }));
    } catch {
      toast('Could not save. Try again.', 'error');
    }
  };
  return (
    <Card className="p-6" data-tour="settings-notifications">
      <h2 className="flex items-center gap-2 font-semibold"><Bell className="h-4 w-4 text-brand-600" /> Email notifications</h2>
      <p className="mt-1 text-sm text-ink-mute">Everything also appears in the bell menu. Turn off the emails you don’t need.</p>
      <ul className="mt-4 divide-y divide-line-soft">
        {data.kinds.map((k) => (
          <li key={k.kind} className="flex items-center justify-between gap-4 py-3">
            <div>
              <p className="text-sm font-medium">{k.label}</p>
              <p className="text-xs text-ink-mute">{k.body}</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={k.email}
              aria-label={`Email me about ${k.label.toLowerCase()}`}
              disabled={!k.optional}
              onClick={() => toggle(k.kind, !k.email)}
              className={cx('relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-50', k.email ? 'bg-brand-600' : 'bg-slate-300')}
            >
              <span className={cx('absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform', k.email ? 'translate-x-[22px]' : 'translate-x-0.5')} />
            </button>
          </li>
        ))}
      </ul>
    </Card>
  );
}
