'use client';

import { Award, ExternalLink, Pencil, Plus, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { Badge, Button, Card, ErrorNote, Field, Input, Modal, PageHeader, Select, Spinner, Textarea, useToast } from '@/components/ui';
import { api, ApiError, useApi } from '@/lib/api';
import { fmtDate } from '@/lib/format';
import type { Scholarship } from '@/lib/types';

const COUNTRIES = ['United States', 'United Kingdom', 'Canada', 'Australia'];
type Form = Omit<Scholarship, 'id' | 'state' | 'myTrack' | '_count' | 'verifiedAt' | 'isActive'> & { markVerified: boolean; isActive: boolean };
const blank = (): Form => ({ slug: '', name: '', provider: '', countries: [], degreeLevels: ['MS'], fundingType: 'FULL', coverage: '', eligibility: '', forBangladesh: true, cycle: '', opensOn: '', deadline: '', deadlineNote: '', link: '', isActive: true, markVerified: true });
const day = (v?: string | null) => (v ? v.slice(0, 10) : '');

export default function AdminScholarshipsPage() {
  const { data, error, loading, reload } = useApi<Scholarship[]>('/scholarships/admin');
  const [edit, setEdit] = useState<{ id?: string; f: Form } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiError | null>(null);
  const toast = useToast();

  const open = (s?: Scholarship) =>
    setEdit(s ? { id: s.id, f: { ...blank(), ...s, cycle: s.cycle ?? '', opensOn: day(s.opensOn), deadline: day(s.deadline), deadlineNote: s.deadlineNote ?? '', markVerified: false } } : { f: blank() });
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setEdit((e) => (e ? { ...e, f: { ...e.f, [k]: v } } : e));
  const toggle = (k: 'countries' | 'degreeLevels', v: string) => set(k, edit!.f[k].includes(v) ? edit!.f[k].filter((x) => x !== v) : [...edit!.f[k], v]);

  const save = async () => {
    if (!edit) return;
    setBusy(true);
    setErr(null);
    const { f } = edit;
    const body = {
      slug: f.slug, name: f.name, provider: f.provider, countries: f.countries, degreeLevels: f.degreeLevels, fundingType: f.fundingType,
      coverage: f.coverage, eligibility: f.eligibility, forBangladesh: f.forBangladesh, link: f.link, isActive: f.isActive, markVerified: f.markVerified,
      cycle: f.cycle || undefined,
      opensOn: f.opensOn ? new Date(f.opensOn).toISOString() : edit.id ? null : undefined,
      deadline: f.deadline ? new Date(f.deadline).toISOString() : edit.id ? null : undefined,
      deadlineNote: f.deadlineNote || undefined,
    };
    try {
      await api(edit.id ? `/scholarships/${edit.id}` : '/scholarships', { method: edit.id ? 'PATCH' : 'POST', json: edit.id ? (({ slug: _s, ...rest }) => rest)(body) : body });
      toast('Saved');
      setEdit(null);
      reload();
    } catch (e) {
      setErr(e instanceof ApiError ? e : new ApiError(0, String(e)));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <PageHeader title="Scholarships" subtitle="The list students see. Check each official page at the start of every cycle and update the dates." actions={<Button onClick={() => open()}><Plus className="h-4 w-4" /> Add scholarship</Button>} />
      <ErrorNote error={error} />
      {loading && !data ? (
        <Spinner />
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="bg-brand-25 text-left text-ink-mute"><tr><th className="px-5 py-3">Scholarship</th><th className="px-5 py-3">Countries</th><th className="px-5 py-3">Deadline</th><th className="px-5 py-3">Checked</th><th className="px-5 py-3">Followers</th><th /></tr></thead>
            <tbody className="divide-y divide-line-soft">
              {data?.map((s) => (
                <tr key={s.id} className={s.isActive ? '' : 'opacity-50'}>
                  <td className="px-5 py-3"><p className="font-medium">{s.name}</p><p className="text-ink-mute">{s.provider}</p></td>
                  <td className="px-5 py-3">{s.countries.join(', ')}</td>
                  <td className="px-5 py-3">{s.deadline ? fmtDate(s.deadline) : <span className="text-ink-faint">Not set</span>}</td>
                  <td className="px-5 py-3">{s.verifiedAt ? <span className="flex items-center gap-1"><ShieldCheck className="h-3 w-3 text-emerald-600" />{fmtDate(s.verifiedAt)}</span> : <Badge tone="amber">Needs check</Badge>}</td>
                  <td className="px-5 py-3 tabular-nums">{s._count?.tracks ?? 0}</td>
                  <td className="px-5 py-3 text-right">
                    <a href={s.link} target="_blank" rel="noreferrer" className="mr-2 inline-block text-ink-faint hover:text-brand-600" aria-label="Official page"><ExternalLink className="h-4 w-4" /></a>
                    <Button size="sm" variant="ghost" onClick={() => open(s)}><Pencil className="h-4 w-4" /> Edit</Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
      {edit && (
        <Modal
          open
          wide
          onClose={() => setEdit(null)}
          title={edit.id ? 'Edit scholarship' : 'Add scholarship'}
          icon={<Award className="h-5 w-5" />}
          footer={<><Button variant="ghost" onClick={() => setEdit(null)}>Cancel</Button><Button onClick={save} loading={busy}>Save</Button></>}
        >
          <ErrorNote error={err} />
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Name" required><Input value={edit.f.name} onChange={(e) => set('name', e.target.value)} /></Field>
            <Field label="Provider" required><Input value={edit.f.provider} onChange={(e) => set('provider', e.target.value)} /></Field>
            {!edit.id && <Field label="Short id" required hint="Lowercase letters, numbers and dashes, e.g. chevening."><Input value={edit.f.slug} onChange={(e) => set('slug', e.target.value.toLowerCase())} /></Field>}
            <Field label="Official page" required><Input value={edit.f.link} onChange={(e) => set('link', e.target.value)} placeholder="https://" /></Field>
            <div>
              <p className="mb-1.5 text-[13px] font-medium">Countries</p>
              <div className="flex flex-wrap gap-2">{COUNTRIES.map((c) => <label key={c} className="flex items-center gap-1.5 text-sm"><input type="checkbox" checked={edit.f.countries.includes(c)} onChange={() => toggle('countries', c)} />{c}</label>)}</div>
            </div>
            <div>
              <p className="mb-1.5 text-[13px] font-medium">Degrees</p>
              <div className="flex gap-3">{['MS', 'PhD'].map((d) => <label key={d} className="flex items-center gap-1.5 text-sm"><input type="checkbox" checked={edit.f.degreeLevels.includes(d)} onChange={() => toggle('degreeLevels', d)} />{d === 'MS' ? 'Master’s' : d}</label>)}</div>
            </div>
            <Field label="Funding">
              <Select value={edit.f.fundingType} onChange={(e) => set('fundingType', e.target.value as Form['fundingType'])}>
                <option value="FULL">Fully funded</option><option value="PARTIAL">Partial award</option><option value="TUITION">Tuition only</option>
              </Select>
            </Field>
            <Field label="Cycle" optional><Input value={edit.f.cycle ?? ''} onChange={(e) => set('cycle', e.target.value)} placeholder="2027-28" /></Field>
            <Field label="Opens" optional><Input type="date" value={edit.f.opensOn ?? ''} onChange={(e) => set('opensOn', e.target.value)} /></Field>
            <Field label="Deadline" optional><Input type="date" value={edit.f.deadline ?? ''} onChange={(e) => set('deadline', e.target.value)} /></Field>
            <Field label="What it covers" required><Textarea value={edit.f.coverage} onChange={(e) => set('coverage', e.target.value)} maxLength={400} /></Field>
            <Field label="Who can apply" required><Textarea value={edit.f.eligibility} onChange={(e) => set('eligibility', e.target.value)} maxLength={400} /></Field>
            <Field label="Deadline note" optional hint="Shown under the date, e.g. “The next round usually opens in August.”"><Textarea value={edit.f.deadlineNote ?? ''} onChange={(e) => set('deadlineNote', e.target.value)} maxLength={300} /></Field>
            <div className="space-y-2 self-end text-sm">
              <label className="flex items-center gap-2"><input type="checkbox" checked={edit.f.markVerified} onChange={(e) => set('markVerified', e.target.checked)} /> I checked these details on the official page today</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={edit.f.isActive} onChange={(e) => set('isActive', e.target.checked)} /> Show to students</label>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
