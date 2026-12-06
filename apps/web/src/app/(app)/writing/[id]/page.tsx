'use client';

import { AlertCircle, CheckCircle2, ChevronLeft, Copy, Gauge, Sparkles, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Badge, Button, Card, cx, ErrorNote, Input, Spinner, Textarea, useToast } from '@/components/ui';
import { api, ApiError, useApi } from '@/lib/api';
import { fmtDate } from '@/lib/format';
import type { Draft, DraftReviewFeedback } from '@/lib/types';

const TARGET: Record<Draft['kind'], string> = { SOP: '800–1,000 words', CV: 'one to two pages', EMAIL: '150–250 words' };
const SEV = { high: { label: 'Fix first', tone: 'red' as const }, medium: { label: 'Improve', tone: 'amber' as const }, low: { label: 'Polish', tone: 'gray' as const } };

function Editor() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const params = useSearchParams();
  const toast = useToast();
  const { data, error, loading, setData } = useApi<Draft>(`/writing/drafts/${id}`);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [saved, setSaved] = useState<'saved' | 'saving' | 'dirty'>('saved');
  const [reviewing, setReviewing] = useState<'' | 'rules' | 'ai'>('');
  const [err, setErr] = useState<ApiError | null>(null);
  const loaded = useRef(false);

  useEffect(() => {
    if (data && !loaded.current) {
      loaded.current = true;
      setTitle(data.title);
      setContent(data.content);
    }
  }, [data]);

  const save = useCallback(async () => {
    setSaved('saving');
    try {
      await api(`/writing/drafts/${id}`, { method: 'PATCH', json: { title: title.trim() || 'Untitled draft', content } });
      setSaved('saved');
    } catch (e) {
      setSaved('dirty');
      setErr(e instanceof ApiError ? e : new ApiError(0, String(e)));
    }
  }, [id, title, content]);

  // Autosave two seconds after typing stops.
  useEffect(() => {
    if (!loaded.current || saved !== 'dirty') return;
    const t = setTimeout(save, 2000);
    return () => clearTimeout(t);
  }, [title, content, saved, save]);

  const review = async (engine: 'rules' | 'ai') => {
    setErr(null);
    setReviewing(engine);
    try {
      if (saved !== 'saved') await save();
      const r = await api<NonNullable<Draft['reviews']>[number]>(`/writing/drafts/${id}/review`, { method: 'POST', json: { engine } });
      setData((d) => (d ? { ...d, reviews: [r, ...(d.reviews ?? [])] } : d));
      if (engine === 'ai' && r.engine !== 'ai') toast('AI review was unavailable, so we ran the instant check.', 'error');
    } catch (e) {
      setErr(e instanceof ApiError ? e : new ApiError(0, String(e)));
    } finally {
      setReviewing('');
    }
  };

  const remove = async () => {
    if (!confirm('Delete this draft?')) return;
    await api(`/writing/drafts/${id}`, { method: 'DELETE' });
    router.push('/writing');
  };

  if (loading && !data) return <Spinner />;
  if (!data) return <ErrorNote error={error} />;
  const words = content.trim() ? content.trim().split(/\s+/).length : 0;
  const latest = data.reviews?.[0];
  const fb = latest?.feedback as DraftReviewFeedback | undefined;

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Link href="/writing" className="flex items-center gap-1 text-sm text-brand-700"><ChevronLeft className="h-4 w-4" /> All drafts</Link>
        <div className="flex items-center gap-2 text-sm text-ink-mute">
          <span aria-live="polite">{saved === 'saving' ? 'Saving…' : saved === 'dirty' ? 'Unsaved changes' : 'Saved'}</span>
          <Button size="sm" variant="ghost" onClick={() => navigator.clipboard.writeText(content).then(() => toast('Copied'))}><Copy className="h-4 w-4" /> Copy text</Button>
          <Button size="sm" variant="ghost" onClick={remove} aria-label="Delete draft"><Trash2 className="h-4 w-4" /></Button>
        </div>
      </div>
      {params.get('ai') && <p className="mb-4 rounded-xl bg-brand-25 px-4 py-3 text-sm text-brand-800">This first draft was written by AI from your profile. Replace every [bracket] with your own details and make it sound like you.</p>}
      <ErrorNote error={err} />
      <div className="grid gap-6 xl:grid-cols-[1fr_380px]">
        <Card className="p-6">
          <Input value={title} onChange={(e) => (setTitle(e.target.value), setSaved('dirty'))} className="mb-4 border-0 px-0 text-xl font-semibold focus:ring-0" aria-label="Title" maxLength={160} />
          <Textarea
            value={content}
            onChange={(e) => (setContent(e.target.value), setSaved('dirty'))}
            rows={28}
            className={cx('font-[450] leading-7', data.kind === 'CV' && 'font-mono text-[13px]')}
            aria-label="Draft text"
            maxLength={30000}
          />
          <p className="mt-2 text-sm text-ink-mute">{words.toLocaleString()} words · aim for {TARGET[data.kind]}</p>
        </Card>

        <div className="space-y-4">
          <Card className="p-5" data-tour="writing-check">
            <p className="font-semibold">Check this draft</p>
            <p className="mt-1 text-sm text-ink-mute">The instant check looks at length, structure, specifics and stock phrases. AI review reads it like an admissions tutor.</p>
            <div className="mt-4 flex gap-2">
              <Button variant="secondary" onClick={() => review('rules')} loading={reviewing === 'rules'} className="flex-1"><Gauge className="h-4 w-4" /> Instant check</Button>
              <Button onClick={() => review('ai')} loading={reviewing === 'ai'} className="flex-1"><Sparkles className="h-4 w-4" /> AI review</Button>
            </div>
          </Card>

          {fb && (
            <Card className="p-5">
              <div className="flex items-center justify-between">
                <p className="font-semibold">{latest!.engine === 'ai' ? 'AI review' : 'Instant check'}</p>
                <span className="text-xs text-ink-mute">{fmtDate(latest!.createdAt)}</span>
              </div>
              <p className="mt-3 text-4xl font-semibold tabular-nums">{fb.score}<span className="text-base font-normal text-ink-mute">/100</span></p>
              <p className="mt-2 text-sm text-ink-soft">{fb.summary}</p>
              {!!fb.issues.length && (
                <ul className="mt-4 space-y-3">
                  {fb.issues.map((i, n) => (
                    <li key={n} className="flex gap-2 text-sm">
                      <AlertCircle className={cx('mt-0.5 h-4 w-4 shrink-0', i.severity === 'high' ? 'text-red-500' : i.severity === 'medium' ? 'text-amber-500' : 'text-ink-faint')} />
                      <span><Badge tone={SEV[i.severity].tone} className="mr-1.5">{SEV[i.severity].label}</Badge>{i.text}</span>
                    </li>
                  ))}
                </ul>
              )}
              {!!fb.strengths.length && (
                <ul className="mt-4 space-y-2 border-t border-line-soft pt-4">
                  {fb.strengths.map((s, n) => (
                    <li key={n} className="flex gap-2 text-sm text-ink-soft"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />{s}</li>
                  ))}
                </ul>
              )}
            </Card>
          )}
          {(data.reviews?.length ?? 0) > 1 && (
            <Card className="p-5">
              <p className="mb-2 text-sm font-semibold">Earlier checks</p>
              <ul className="space-y-1 text-sm text-ink-mute">
                {data.reviews!.slice(1, 6).map((r, n) => (
                  <li key={n} className="flex justify-between"><span>{r.engine === 'ai' ? 'AI review' : 'Instant check'} · {fmtDate(r.createdAt)}</span><span className="tabular-nums">{r.score}/100</span></li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}

export default function DraftPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <Editor />
    </Suspense>
  );
}
