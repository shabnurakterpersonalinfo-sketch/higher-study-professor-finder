'use client';

import { FileText, Mail, PenLine, Plus, ScrollText, Sparkles } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState } from 'react';
import { ProfessorPicker } from '@/components/professor-picker';
import { Badge, Button, Card, Empty, ErrorNote, Field, Modal, PageHeader, Select, Spinner } from '@/components/ui';
import { api, ApiError, useApi } from '@/lib/api';
import { fmtDate } from '@/lib/format';
import type { Draft, ProfessorDetail, ProfessorRow } from '@/lib/types';

const KIND = {
  SOP: { label: 'Statement of purpose', icon: <ScrollText className="h-5 w-5" /> },
  CV: { label: 'Academic CV', icon: <FileText className="h-5 w-5" /> },
  EMAIL: { label: 'Professor email', icon: <Mail className="h-5 w-5" /> },
} as const;
type Kind = keyof typeof KIND;

interface Usage {
  available: boolean;
  used: number;
  limit: number;
}
interface MyApp {
  id: string;
  program: { id: string; programName: string; university: { name: string } };
}

function NewDraft({ onClose, initialKind, initialProfessorId }: { onClose: () => void; initialKind: Kind; initialProfessorId?: string }) {
  const router = useRouter();
  const [kind, setKind] = useState<Kind>(initialKind);
  const [programId, setProgramId] = useState('');
  const [professor, setProfessor] = useState<ProfessorRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiError | null>(null);
  const apps = useApi<{ columns: { items: MyApp[] }[] }>(kind === 'SOP' ? '/applications' : null).data;
  const programs = apps?.columns.flatMap((c) => c.items) ?? [];

  useEffect(() => {
    if (initialProfessorId) api<ProfessorDetail>(`/professors/${initialProfessorId}`).then((p) => setProfessor({ ...p, universityName: p.university.name })).catch(() => setProfessor(null));
  }, [initialProfessorId]);

  const create = async () => {
    setBusy(true);
    setErr(null);
    try {
      const gen = await api<{ engine: string; title: string; content: string }>('/writing/generate', {
        method: 'POST',
        json: { kind, programId: kind === 'SOP' ? programId || undefined : undefined, professorId: kind === 'EMAIL' ? professor?.id : undefined },
      });
      const d = await api<Draft>('/writing/drafts', {
        method: 'POST',
        json: { kind, title: gen.title.slice(0, 160), content: gen.content, programId: kind === 'SOP' ? programId || undefined : undefined, professorId: kind === 'EMAIL' ? professor?.id : undefined },
      });
      router.push(`/writing/${d.id}${gen.engine === 'ai' ? '?ai=1' : ''}`);
    } catch (e) {
      setErr(e instanceof ApiError ? e : new ApiError(0, String(e)));
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="New draft"
      subtitle="We start it from your profile so you never face a blank page."
      icon={<PenLine className="h-5 w-5" />}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={create} loading={busy} disabled={kind === 'EMAIL' && !professor}>Create draft</Button>
        </>
      }
    >
      <div className="space-y-4">
        <ErrorNote error={err} />
        <div className="grid grid-cols-3 gap-2" role="radiogroup">
          {(Object.keys(KIND) as Kind[]).map((k) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={kind === k}
              onClick={() => setKind(k)}
              className={`flex flex-col items-center gap-2 rounded-2xl border p-4 text-sm ${kind === k ? 'border-brand-400 bg-brand-25 text-brand-700' : 'border-line text-ink-soft hover:border-slate-300'}`}
            >
              {KIND[k].icon}
              {KIND[k].label}
            </button>
          ))}
        </div>
        {kind === 'SOP' && (
          <Field label="For which application?" optional hint="Linking it lets the check confirm you name the university and programme.">
            <Select value={programId} onChange={(e) => setProgramId(e.target.value)}>
              <option value="">General statement</option>
              {programs.map((a) => <option key={a.id} value={a.program.id}>{a.program.university.name}: {a.program.programName}</option>)}
            </Select>
          </Field>
        )}
        {kind === 'EMAIL' && (
          <Field label="Professor" required>
            <ProfessorPicker value={professor} onChange={(p) => setProfessor(p)} />
          </Field>
        )}
      </div>
    </Modal>
  );
}

function WritingList() {
  const params = useSearchParams();
  const { data, error, loading } = useApi<Draft[]>('/writing/drafts');
  const usage = useApi<Usage>('/writing/usage').data;
  const [creating, setCreating] = useState<Kind | null>(null);
  const opened = useRef(false);

  useEffect(() => {
    const k = params.get('new') as Kind | null;
    if (k && KIND[k] && !opened.current) {
      opened.current = true;
      setCreating(k);
    }
  }, [params]);

  return (
    <div>
      <PageHeader
        title="SOP & CV studio"
        subtitle="Draft your statement of purpose, CV and professor emails, then check them before you send."
        actions={<Button onClick={() => setCreating('SOP')} data-tour="writing-new"><Plus className="h-4 w-4" /> New draft</Button>}
      />
      {usage && (
        <Card className="mb-6 flex flex-wrap items-center gap-3 p-4 text-sm" data-tour="writing-ai">
          <Sparkles className="h-4 w-4 text-brand-600" />
          {!usage.available ? (
            <span className="text-ink-mute">The instant check and templates are ready. AI drafts and reviews will appear here once they’re switched on.</span>
          ) : usage.limit ? (
            <span>AI drafts and reviews this month: <b className="tabular-nums">{usage.used}</b> of {usage.limit}</span>
          ) : (
            <span className="text-ink-mute">
              You have the instant check and templates. <Link href="/purchase-plan" className="font-medium text-brand-700">Pro</Link> adds AI first drafts and detailed AI reviews.
            </span>
          )}
        </Card>
      )}
      <ErrorNote error={error} />
      {loading && !data ? (
        <Spinner />
      ) : !data?.length ? (
        <Empty icon={<PenLine />} title="No drafts yet" action={<Button onClick={() => setCreating('SOP')}><Plus className="h-4 w-4" /> Start a statement of purpose</Button>}>
          Most students start with the statement of purpose, then adapt it for each university.
        </Empty>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {data.map((d) => {
            const last = d.reviews?.[0];
            const words = d.content.trim() ? d.content.trim().split(/\s+/).length : 0;
            return (
              <Link key={d.id} href={`/writing/${d.id}`}>
                <Card className="h-full p-5 transition-shadow hover:shadow-lift">
                  <div className="flex items-center gap-2 text-brand-600">{KIND[d.kind].icon}<span className="text-sm font-medium">{KIND[d.kind].label}</span></div>
                  <p className="mt-3 line-clamp-2 font-semibold">{d.title}</p>
                  <p className="mt-1 text-sm text-ink-mute">{words.toLocaleString()} words · edited {fmtDate(d.updatedAt)}</p>
                  {last?.score != null && <Badge tone={last.score >= 80 ? 'green' : last.score >= 60 ? 'amber' : 'red'} className="mt-3">Last check: {last.score}/100</Badge>}
                </Card>
              </Link>
            );
          })}
        </div>
      )}
      {creating && <NewDraft initialKind={creating} initialProfessorId={params.get('professorId') ?? undefined} onClose={() => setCreating(null)} />}
    </div>
  );
}

export default function WritingPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <WritingList />
    </Suspense>
  );
}
