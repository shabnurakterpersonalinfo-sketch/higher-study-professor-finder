'use client';

import { CheckCircle2, Clock, Database, ExternalLink, GitMerge, Loader2, Play, Upload, XCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Badge, Button, Card, Empty, ErrorNote, Field, PageHeader, Select, Spinner, StatCard, useToast } from '@/components/ui';
import { api, ApiError, apiUpload, useApi } from '@/lib/api';
import { fmtDate, fmtNum, fmtTime } from '@/lib/format';

interface Run {
  id: string;
  source: string;
  status: 'QUEUED' | 'RUNNING' | 'SUCCESS' | 'FAILED';
  startedAt: string;
  finishedAt: string | null;
  stats: Record<string, number | string | string[]> | null;
  error: string | null;
  triggeredBy?: { email: string } | null;
}
interface Overview {
  sources: { id: string; title: string; body: string; license: string; url: string; needs?: string; lastRun: Run | null }[];
  registers: { code: string; label: string; country: string; universities: number }[];
  totals: { universities: Record<string, number>; programs: Record<string, number>; professors: Record<string, number> };
  config: { openalexKey: boolean; scorecardKey: boolean; scheduled: boolean };
}
interface Dup {
  reason: string;
  a: { id: string; name: string; location: string; source: string; professors: number; programs: number };
  b: Dup['a'];
}

const STATUS = {
  QUEUED: { tone: 'gray' as const, icon: <Clock className="h-3 w-3" />, label: 'Queued' },
  RUNNING: { tone: 'blue' as const, icon: <Loader2 className="h-3 w-3 animate-spin" />, label: 'Running' },
  SUCCESS: { tone: 'green' as const, icon: <CheckCircle2 className="h-3 w-3" />, label: 'Done' },
  FAILED: { tone: 'red' as const, icon: <XCircle className="h-3 w-3" />, label: 'Failed' },
};
const sum = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);

function Stats({ stats }: { stats: Run['stats'] }) {
  if (!stats) return null;
  const nums = Object.entries(stats).filter(([, v]) => typeof v === 'number') as [string, number][];
  const lists = Object.entries(stats).filter(([, v]) => Array.isArray(v)) as [string, string[]][];
  return (
    <div className="mt-2 text-xs text-ink-mute">
      {nums.map(([k, v]) => `${k.replace(/([A-Z])/g, ' $1').toLowerCase()}: ${fmtNum(v)}`).join(' · ')}
      {lists.map(([k, v]) => (
        <details key={k} className="mt-1">
          <summary className="cursor-pointer">{k.replace(/([A-Z])/g, ' $1').toLowerCase()} ({v.length})</summary>
          <p className="mt-1 max-h-32 overflow-y-auto">{v.join('; ')}</p>
        </details>
      ))}
    </div>
  );
}

export default function DataSourcesPage() {
  const { data, error, loading, reload } = useApi<Overview>('/admin/data-sources');
  const runs = useApi<Run[]>('/admin/data-sources/runs');
  const reloadRuns = runs.reload;
  const dups = useApi<Dup[]>('/admin/data-sources/duplicates');
  const [register, setRegister] = useState<'OFS' | 'DLI'>('OFS');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState<ApiError | null>(null);
  const toast = useToast();

  // Refresh while something is running.
  const active = data?.sources.some((s) => s.lastRun && ['QUEUED', 'RUNNING'].includes(s.lastRun.status));
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => (reload(), reloadRuns()), 5000);
    return () => clearInterval(t);
  }, [active, reload, reloadRuns]);

  const run = async (source: string) => {
    setBusy(source);
    setErr(null);
    try {
      await api(`/admin/data-sources/${source}/run`, { method: 'POST', json: {} });
      toast('Started. You can leave this page; progress is saved.');
      reload();
      runs.reload();
    } catch (e) {
      setErr(e instanceof ApiError ? e : new ApiError(0, String(e)));
    } finally {
      setBusy('');
    }
  };

  const uploadRegister = async () => {
    if (!file) return;
    setBusy('register');
    setErr(null);
    const form = new FormData();
    form.append('register', register);
    form.append('file', file);
    try {
      await apiUpload('/admin/data-sources/register', form);
      toast('Register uploaded. Matching runs in the background.');
      setFile(null);
      reload();
      runs.reload();
    } catch (e) {
      setErr(e instanceof ApiError ? e : new ApiError(0, String(e)));
    } finally {
      setBusy('');
    }
  };

  const merge = async (from: Dup['a'], into: Dup['a']) => {
    if (!confirm(`Merge “${from.name}” (${from.source}) into “${into.name}” (${into.source})? Its programmes, professors and bookmarks move over and it is deleted.`)) return;
    try {
      await api(`/admin/data-sources/merge/${from.id}`, { method: 'POST', json: { intoId: into.id } });
      toast('Merged');
      dups.reload();
      reload();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Merge failed', 'error');
    }
  };

  if (loading && !data) return <Spinner />;
  return (
    <div>
      <PageHeader title="Data sources" subtitle="Real universities, programmes and researchers from official and open datasets. Each run updates records in place and never overwrites what staff typed." />
      <ErrorNote error={error ?? err} />
      {data && (
        <>
          <div className="mb-6 grid gap-4 sm:grid-cols-3">
            <StatCard label="Universities" value={fmtNum(sum(data.totals.universities))} sub={Object.entries(data.totals.universities).map(([k, v]) => `${k} ${fmtNum(v)}`).join(' · ')} icon={<Database className="h-5 w-5" />} />
            <StatCard label="Programmes" value={fmtNum(sum(data.totals.programs))} sub={Object.entries(data.totals.programs).map(([k, v]) => `${k} ${fmtNum(v)}`).join(' · ')} icon={<Database className="h-5 w-5" />} />
            <StatCard label="Researchers" value={fmtNum(sum(data.totals.professors))} sub={Object.entries(data.totals.professors).map(([k, v]) => `${k} ${fmtNum(v)}`).join(' · ')} icon={<Database className="h-5 w-5" />} />
          </div>
          {(!data.config.openalexKey || !data.config.scorecardKey) && (
            <p className="mb-6 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800">
              {!data.config.openalexKey && 'Set OPENALEX_API_KEY on the worker (free at openalex.org/settings/api) for its own daily budget. '}
              {!data.config.scorecardKey && 'Set SCORECARD_API_KEY (free at api.data.gov/signup) before importing US programmes.'}
            </p>
          )}
          <p className="mb-3 text-sm text-ink-mute">Run in this order the first time: universities, US programmes, Australian courses, then researchers. {data.config.scheduled ? 'After that they refresh on the 1st of every month.' : 'Monthly refresh is off (DATA_SYNC_SCHEDULE=off).'}</p>
          <div className="grid gap-4 lg:grid-cols-2">
            {data.sources.filter((s) => s.id !== 'register').map((s) => {
              const r = s.lastRun;
              return (
                <Card key={s.id} className="flex flex-col p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-semibold">{s.title}</p>
                      <p className="mt-1 text-sm text-ink-mute">{s.body}</p>
                    </div>
                    <a href={s.url} target="_blank" rel="noreferrer" className="text-ink-faint hover:text-brand-600" aria-label={`${s.title} website`}><ExternalLink className="h-4 w-4" /></a>
                  </div>
                  <p className="mt-2 text-xs text-ink-faint">Licence: {s.license}{s.needs ? ` · ${s.needs}` : ''}</p>
                  {r && (
                    <div className="mt-3 rounded-xl bg-canvas px-3 py-2 text-sm">
                      <span className="flex items-center gap-2">
                        <Badge tone={STATUS[r.status].tone} className="gap-1">{STATUS[r.status].icon}{STATUS[r.status].label}</Badge>
                        <span className="text-ink-mute">{fmtDate(r.startedAt)} {fmtTime(r.startedAt)}</span>
                      </span>
                      {r.error && <p className="mt-1 text-xs text-red-600">{r.error}</p>}
                      <Stats stats={r.stats} />
                    </div>
                  )}
                  <Button className="mt-4 self-start" size="sm" onClick={() => run(s.id)} loading={busy === s.id} disabled={!!r && ['QUEUED', 'RUNNING'].includes(r.status)}>
                    <Play className="h-4 w-4" /> Run now
                  </Button>
                </Card>
              );
            })}
          </div>

          <Card className="mt-6 p-5">
            <p className="font-semibold">Official registers</p>
            <p className="mt-1 text-sm text-ink-mute">Universities on an official register show a verified badge to students. US and Australian registers update with their imports above; upload the UK and Canada lists yourself.</p>
            <div className="mt-4 grid gap-3 sm:grid-cols-4">
              {data.registers.map((r) => (
                <div key={r.code} className="rounded-xl bg-canvas px-3 py-2 text-sm">
                  <p className="font-medium">{r.label}</p>
                  <p className="text-ink-mute">{fmtNum(r.universities)} matched</p>
                </div>
              ))}
            </div>
            <div className="mt-5 grid items-end gap-3 sm:grid-cols-[180px_1fr_auto]">
              <Field label="Register">
                <Select value={register} onChange={(e) => setRegister(e.target.value as 'OFS' | 'DLI')}>
                  <option value="OFS">OfS Register (England)</option>
                  <option value="DLI">IRCC DLI list (Canada)</option>
                </Select>
              </Field>
              <Field label="File" hint={register === 'OFS' ? 'Download the register from the OfS website and save it as CSV.' : 'Save the DLI list page (.html) or copy its table into a CSV.'}>
                <input type="file" accept=".csv,.html,.htm,.txt" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="block w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-brand-50 file:px-3 file:py-2 file:text-brand-700" />
              </Field>
              <Button onClick={uploadRegister} loading={busy === 'register'} disabled={!file}><Upload className="h-4 w-4" /> Upload</Button>
            </div>
          </Card>
        </>
      )}

      <Card className="mt-6 p-5">
        <p className="flex items-center gap-2 font-semibold"><GitMerge className="h-4 w-4 text-brand-600" /> Possible duplicate universities</p>
        <p className="mt-1 text-sm text-ink-mute">Same or very similar names in the same country. Keep the one with more data; the other’s programmes, professors and bookmarks move across.</p>
        {!dups.data ? (
          <Spinner inline />
        ) : !dups.data.length ? (
          <Empty title="No duplicates found" />
        ) : (
          <ul className="mt-4 divide-y divide-line-soft">
            {dups.data.map((d) => (
              <li key={d.a.id + d.b.id} className="grid gap-3 py-3 md:grid-cols-[1fr_1fr_auto] md:items-center">
                {[d.a, d.b].map((u) => (
                  <div key={u.id} className="text-sm">
                    <p className="font-medium">{u.name}</p>
                    <p className="text-ink-mute">{u.location} · {u.source} · {u.programs} programmes · {u.professors} people</p>
                  </div>
                ))}
                <div className="flex flex-wrap gap-2">
                  <Badge tone="amber">{d.reason}</Badge>
                  <Button size="sm" variant="ghost" onClick={() => merge(d.b, d.a)}>Keep first</Button>
                  <Button size="sm" variant="ghost" onClick={() => merge(d.a, d.b)}>Keep second</Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card className="mt-6 overflow-x-auto">
        <p className="px-5 pt-5 font-semibold">Recent runs</p>
        <table className="mt-3 w-full min-w-[640px] text-sm">
          <thead className="bg-brand-25 text-left text-ink-mute"><tr><th className="px-5 py-2">Source</th><th className="px-5 py-2">Started</th><th className="px-5 py-2">By</th><th className="px-5 py-2">Status</th><th className="px-5 py-2">Result</th></tr></thead>
          <tbody className="divide-y divide-line-soft">
            {runs.data?.map((r) => (
              <tr key={r.id}>
                <td className="px-5 py-2">{r.source}</td>
                <td className="px-5 py-2">{fmtDate(r.startedAt)} {fmtTime(r.startedAt)}</td>
                <td className="px-5 py-2 text-ink-mute">{r.triggeredBy?.email ?? 'Schedule'}</td>
                <td className="px-5 py-2"><Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge></td>
                <td className="px-5 py-2 text-xs text-ink-mute">{r.error ?? (r.stats ? Object.entries(r.stats).filter(([, v]) => typeof v === 'number').map(([k, v]) => `${k} ${v}`).join(', ') : '')}</td>
              </tr>
            ))}
            {!runs.data?.length && <tr><td colSpan={5} className="px-5 py-6 text-center text-ink-mute">No runs yet.</td></tr>}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
