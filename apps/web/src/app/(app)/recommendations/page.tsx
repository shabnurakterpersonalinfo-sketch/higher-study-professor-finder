'use client';

import { CheckCircle2, Circle, Copy, FileSignature, Lock, Plus, Send, XCircle } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Badge, Button, Card, Empty, ErrorNote, Field, Input, Modal, PageHeader, Spinner, Textarea, useToast } from '@/components/ui';
import { api, ApiError, useApi } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtDate } from '@/lib/format';
import type { RecommendationReq } from '@/lib/types';

const STATUS: Record<RecommendationReq['status'], { label: string; tone: 'gray' | 'blue' | 'amber' | 'green' | 'red' }> = {
  REQUESTED: { label: 'Sent', tone: 'gray' },
  VIEWED: { label: 'Opened', tone: 'blue' },
  IN_PROGRESS: { label: 'In progress', tone: 'amber' },
  COMPLETED: { label: 'All submitted', tone: 'green' },
  DECLINED: { label: 'Declined', tone: 'red' },
  CANCELLED: { label: 'Cancelled', tone: 'gray' },
};

interface MyApp {
  id: string;
  deadline?: string | null;
  program: { programName: string; university: { name: string } };
}

function NewRequest({ onClose, onCreated }: { onClose: () => void; onCreated: (link: string) => void }) {
  const apps = useApi<{ columns: { items: MyApp[] }[] }>('/applications').data;
  const list = apps?.columns.flatMap((c) => c.items) ?? [];
  const [f, setF] = useState({ refereeName: '', refereeEmail: '', refereeTitle: '', relationship: '', message: '', dueDate: '' });
  const [ids, setIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiError | null>(null);
  const submit = async () => {
    setBusy(true);
    setErr(null);
    try {
      const r = await api<RecommendationReq>('/recommendations', {
        method: 'POST',
        json: { ...f, refereeTitle: f.refereeTitle || undefined, relationship: f.relationship || undefined, message: f.message || undefined, dueDate: f.dueDate || undefined, applicationIds: ids },
      });
      onCreated(r.link ?? '');
    } catch (e) {
      setErr(e instanceof ApiError ? e : new ApiError(0, String(e)));
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title="Ask for a recommendation"
      subtitle="Your referee gets one private link listing every university and deadline. They tick each one off as they submit."
      icon={<FileSignature className="h-5 w-5" />}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={submit} loading={busy} disabled={!f.refereeName || !f.refereeEmail || !ids.length}><Send className="h-4 w-4" /> Send request</Button>
        </>
      }
    >
      <div className="grid gap-6 md:grid-cols-2">
        <div className="space-y-4">
          <ErrorNote error={err} />
          <Field label="Referee’s name" required><Input value={f.refereeName} onChange={(e) => setF({ ...f, refereeName: e.target.value })} placeholder="Dr. Farhana Ahmed" /></Field>
          <Field label="Referee’s email" required><Input type="email" value={f.refereeEmail} onChange={(e) => setF({ ...f, refereeEmail: e.target.value })} /></Field>
          <Field label="Their title" optional><Input value={f.refereeTitle} onChange={(e) => setF({ ...f, refereeTitle: e.target.value })} placeholder="Associate Professor, CSE, BUET" /></Field>
          <Field label="How they know you" optional><Input value={f.relationship} onChange={(e) => setF({ ...f, relationship: e.target.value })} placeholder="Thesis supervisor, 2024–25" /></Field>
          <Field label="Please submit by" optional hint="Give them at least two weeks before your earliest deadline."><Input type="date" value={f.dueDate} onChange={(e) => setF({ ...f, dueDate: e.target.value })} /></Field>
          <Field label="Message" optional hint="A line on what you’d like them to highlight helps."><Textarea value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} rows={4} maxLength={2000} /></Field>
        </div>
        <div>
          <p className="mb-2 text-[13px] font-medium">Applications they should write for <span className="text-red-500">*</span></p>
          {!list.length ? (
            <p className="rounded-xl bg-canvas p-4 text-sm text-ink-mute">Add applications first; the referee sees each university and deadline.</p>
          ) : (
            <ul className="max-h-[420px] space-y-2 overflow-y-auto">
              {list.map((a) => (
                <li key={a.id}>
                  <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-line p-3 hover:border-slate-300">
                    <input type="checkbox" className="mt-1" checked={ids.includes(a.id)} onChange={(e) => setIds((x) => (e.target.checked ? [...x, a.id] : x.filter((i) => i !== a.id)))} />
                    <span className="text-sm">
                      <span className="block font-medium">{a.program.university.name}</span>
                      <span className="block text-ink-mute">{a.program.programName}{a.deadline ? ` · deadline ${fmtDate(a.deadline)}` : ''}</span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Modal>
  );
}

export default function RecommendationsPage() {
  const { me } = useAuth();
  const { data, error, loading, reload } = useApi<RecommendationReq[]>('/recommendations');
  const [creating, setCreating] = useState(false);
  const [link, setLink] = useState('');
  const toast = useToast();
  const allowed = me && (me.role !== 'GU' || me.plan === 'PRO' || me.plan === 'PREMIUM');

  const act = async (r: RecommendationReq, what: 'remind' | 'cancel') => {
    if (what === 'cancel' && !confirm(`Cancel the request to ${r.refereeName}? Their link will stop working.`)) return;
    try {
      const res = await api<{ link?: string }>(`/recommendations/${r.id}/${what}`, { method: 'POST' });
      toast(what === 'remind' ? `Reminder sent to ${r.refereeName}` : 'Request cancelled');
      if (res.link) setLink(res.link);
      reload();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Something went wrong', 'error');
    }
  };

  return (
    <div>
      <PageHeader
        title="Recommendations"
        subtitle="Track every letter your referees write. They never need an account, and their letters go straight to the universities."
        actions={allowed && <Button onClick={() => setCreating(true)} data-tour="lor-new"><Plus className="h-4 w-4" /> Ask a referee</Button>}
      />
      {link && (
        <Card className="mb-6 flex flex-wrap items-center gap-3 border-brand-200 p-4 text-sm">
          <span className="flex-1">We emailed your referee. You can also send this private link yourself (it replaces any earlier link):<br /><code className="break-all text-brand-800">{link}</code></span>
          <Button size="sm" variant="secondary" onClick={() => navigator.clipboard.writeText(link).then(() => toast('Link copied'))}><Copy className="h-4 w-4" /> Copy</Button>
        </Card>
      )}
      <ErrorNote error={error} />
      {!allowed && me ? (
        <Empty icon={<Lock />} title="Recommendation requests come with Pro and Premium" action={<Link href="/purchase-plan"><Button>See plans</Button></Link>}>
          Send each referee one link with all your universities and deadlines, and see which letters are in without chasing by phone.
        </Empty>
      ) : loading && !data ? (
        <Spinner />
      ) : !data?.length ? (
        <Empty icon={<FileSignature />} title="No requests yet" action={<Button onClick={() => setCreating(true)}><Plus className="h-4 w-4" /> Ask your first referee</Button>}>
          Most programmes ask for two or three letters. Ask early: four to six weeks before your first deadline.
        </Empty>
      ) : (
        <div className="space-y-4">
          {data.map((r) => {
            const open = ['REQUESTED', 'VIEWED', 'IN_PROGRESS'].includes(r.status);
            return (
              <Card key={r.id} className="p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold">{r.refereeName}</p>
                    <p className="text-sm text-ink-mute">{[r.refereeTitle, r.refereeEmail].filter(Boolean).join(' · ')}</p>
                    <p className="mt-1 text-sm text-ink-mute">Asked {fmtDate(r.createdAt)}{r.dueDate ? ` · due ${fmtDate(r.dueDate)}` : ''}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge>
                    <span className="text-sm tabular-nums text-ink-mute">{r.submittedIds.length}/{r.applicationIds.length}</span>
                  </div>
                </div>
                <ul className="mt-4 grid gap-2 sm:grid-cols-2">
                  {r.applications.map((a) => (
                    <li key={a.id} className="flex items-center gap-2 text-sm">
                      {a.submitted ? <CheckCircle2 className="h-4 w-4 text-emerald-500" /> : <Circle className="h-4 w-4 text-ink-faint" />}
                      <span>{a.university}<span className="text-ink-mute"> · {a.program}</span></span>
                    </li>
                  ))}
                </ul>
                {r.refereeNote && <p className="mt-3 rounded-xl bg-canvas px-3 py-2 text-sm text-ink-soft">“{r.refereeNote}”</p>}
                {open && (
                  <div className="mt-4 flex gap-2">
                    <Button size="sm" variant="secondary" onClick={() => act(r, 'remind')}><Send className="h-4 w-4" /> Send reminder</Button>
                    <Button size="sm" variant="ghost" onClick={() => act(r, 'cancel')}><XCircle className="h-4 w-4" /> Cancel</Button>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}
      {creating && (
        <NewRequest
          onClose={() => setCreating(false)}
          onCreated={(l) => {
            setCreating(false);
            setLink(l);
            toast('Request sent');
            reload();
          }}
        />
      )}
    </div>
  );
}
