'use client';

import { CheckCircle2, ExternalLink, GraduationCap } from 'lucide-react';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Button, Card, ErrorNote, Spinner, Textarea } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { fmtDate } from '@/lib/format';

interface Request {
  studentName: string;
  refereeName: string;
  message?: string | null;
  dueDate?: string | null;
  status: string;
  items: { id: string; university: string; program: string; deadline?: string | null; link?: string | null; submitted: boolean }[];
}

/** The referee's page. No account: the private link is the key. */
export default function RecommendPage() {
  const { token } = useParams<{ token: string }>();
  const [data, setData] = useState<Request | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<'' | 'confirm' | 'decline'>('');
  const [done, setDone] = useState('');

  useEffect(() => {
    api<Request>(`/public/recommendations/${token}`)
      .then((d) => (setData(d), setPicked(d.items.filter((i) => i.submitted).map((i) => i.id))))
      .catch((e) => setError(e instanceof ApiError ? e : new ApiError(0, String(e))));
  }, [token]);

  const respond = async (action: 'confirm' | 'decline') => {
    if (action === 'decline' && !confirm(`Let ${data?.studentName} know you can’t write this recommendation?`)) return;
    setBusy(action);
    try {
      const r = await api<{ status: string }>(`/public/recommendations/${token}`, { method: 'POST', json: { action, submittedIds: picked, note: note || undefined } });
      setDone(r.status === 'DECLINED' ? `We’ve let ${data?.studentName} know. Thank you for replying.` : r.status === 'COMPLETED' ? `Thank you. ${data?.studentName} can see that every letter is in.` : `Saved. ${data?.studentName} can see which letters are in. Come back to this link to tick off the rest.`);
      setData((d) => (d ? { ...d, status: r.status, items: d.items.map((i) => ({ ...i, submitted: picked.includes(i.id) })) } : d));
    } catch (e) {
      setError(e instanceof ApiError ? e : new ApiError(0, String(e)));
    } finally {
      setBusy('');
    }
  };

  return (
    <main className="min-h-screen bg-canvas px-4 py-10">
      <div className="mx-auto max-w-2xl">
        <p className="mb-6 flex items-center gap-2 font-semibold text-brand-700"><GraduationCap className="h-5 w-5" /> HigherStudy</p>
        {error ? (
          <Card className="p-6"><ErrorNote error={error} /></Card>
        ) : !data ? (
          <Spinner />
        ) : (
          <Card className="p-7">
            <h1 className="text-2xl font-semibold leading-tight">Recommendation for {data.studentName}</h1>
            <p className="mt-2 text-ink-soft">
              Dear {data.refereeName}, {data.studentName} is applying to the programmes below{data.dueDate ? ` and asked if you could submit by ${fmtDate(data.dueDate)}` : ''}. Each university emails you its own upload link once the application is submitted; your letter goes to them, not to HigherStudy.
            </p>
            {data.message && <blockquote className="mt-4 rounded-xl border-l-4 border-brand-300 bg-brand-25 px-4 py-3 text-sm text-ink-soft">{data.message}</blockquote>}
            {done ? (
              <p className="mt-6 flex items-start gap-2 rounded-xl bg-emerald-50 px-4 py-3 text-emerald-800"><CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" />{done}</p>
            ) : data.status === 'DECLINED' ? (
              <p className="mt-6 rounded-xl bg-canvas px-4 py-3 text-ink-mute">You declined this request.</p>
            ) : (
              <>
                <h2 className="mt-7 font-semibold">Tick each one once you’ve submitted</h2>
                <ul className="mt-3 space-y-2">
                  {data.items.map((i) => (
                    <li key={i.id}>
                      <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-line bg-white p-4 hover:border-slate-300">
                        <input type="checkbox" className="mt-1 h-4 w-4" checked={picked.includes(i.id)} onChange={(e) => setPicked((x) => (e.target.checked ? [...x, i.id] : x.filter((y) => y !== i.id)))} />
                        <span className="flex-1">
                          <span className="block font-medium">{i.university}</span>
                          <span className="block text-sm text-ink-mute">{i.program}{i.deadline ? ` · application deadline ${fmtDate(i.deadline)}` : ''}</span>
                        </span>
                        {i.link && <a href={i.link} target="_blank" rel="noreferrer" className="text-sm text-brand-700" onClick={(e) => e.stopPropagation()}>Programme <ExternalLink className="inline h-3 w-3" /></a>}
                      </label>
                    </li>
                  ))}
                </ul>
                <label className="mt-5 block text-sm font-medium">Note to {data.studentName} <span className="font-normal text-ink-faint">· optional</span></label>
                <Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={1000} className="mt-1.5" />
                <div className="mt-5 flex flex-wrap justify-between gap-3">
                  <Button variant="ghost" onClick={() => respond('decline')} loading={busy === 'decline'}>I can’t write this</Button>
                  <Button onClick={() => respond('confirm')} loading={busy === 'confirm'}>Save</Button>
                </div>
              </>
            )}
          </Card>
        )}
        <p className="mt-6 text-center text-xs text-ink-faint">This private link was sent only to you. Don’t forward it.</p>
      </div>
    </main>
  );
}
