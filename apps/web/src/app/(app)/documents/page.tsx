'use client';

import { Download, FileText, FolderLock, ImageIcon, Lock, Trash2, Upload } from 'lucide-react';
import Link from 'next/link';
import { useRef, useState } from 'react';
import { Badge, Button, Card, Empty, ErrorNote, Field, Input, Modal, PageHeader, Select, Spinner, useToast } from '@/components/ui';
import { api, ApiError, apiDownload, apiUpload, useApi } from '@/lib/api';
import { fmtBytes, fmtDate } from '@/lib/format';
import type { VaultDoc } from '@/lib/types';

const KINDS: Record<string, string> = {
  TRANSCRIPT: 'Transcripts',
  DEGREE_CERTIFICATE: 'Degree certificates',
  TEST_REPORT: 'Test reports (IELTS, TOEFL, GRE)',
  PASSPORT: 'Passport',
  CV: 'CV',
  SOP: 'Statements of purpose',
  RECOMMENDATION: 'Recommendation letters',
  FINANCIAL: 'Financial documents',
  PUBLICATION: 'Publications',
  OTHER: 'Other',
};

interface Vault {
  items: VaultDoc[];
  usage: { usedBytes: number; limitBytes: number; count: number };
}

export default function DocumentsPage() {
  const { data, error, loading, reload } = useApi<Vault>('/documents');
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState('TRANSCRIPT');
  const [title, setTitle] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiError | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const toast = useToast();

  const upload = async () => {
    if (!file) return;
    setBusy(true);
    setErr(null);
    const form = new FormData();
    form.append('kind', kind);
    if (title.trim()) form.append('title', title.trim());
    form.append('file', file);
    try {
      await apiUpload('/documents', form);
      toast('Uploaded');
      setOpen(false);
      setFile(null);
      setTitle('');
      reload();
    } catch (e) {
      setErr(e instanceof ApiError ? e : new ApiError(0, String(e)));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (d: VaultDoc) => {
    if (!confirm(`Delete “${d.title}”? This can’t be undone.`)) return;
    await api(`/documents/${d.id}`, { method: 'DELETE' });
    toast('Deleted');
    reload();
  };

  const locked = data && data.usage.limitBytes === 0;
  const pct = data && data.usage.limitBytes ? Math.min(100, Math.round((data.usage.usedBytes / data.usage.limitBytes) * 100)) : 0;
  const groups = Object.keys(KINDS).map((k) => [k, (data?.items ?? []).filter((d) => d.kind === k)] as const).filter(([, l]) => l.length);

  return (
    <div>
      <PageHeader
        title="Documents"
        subtitle="Keep every file universities ask for in one private place. Only you can open them."
        actions={!locked && <Button onClick={() => setOpen(true)} data-tour="docs-upload"><Upload className="h-4 w-4" /> Upload</Button>}
      />
      <ErrorNote error={error} />
      {loading && !data ? (
        <Spinner />
      ) : locked ? (
        <Empty icon={<Lock />} title="The document vault comes with Starter and above" action={<Link href="/purchase-plan"><Button>See plans</Button></Link>}>
          Store transcripts, test reports, passport copy and CV, ready to attach to any application. Files you upload stay yours if you change plan.
          {data.items.length > 0 && ` You have ${data.items.length} file${data.items.length > 1 ? 's' : ''} from before; you can still download them below.`}
        </Empty>
      ) : (
        data && (
          <Card className="mb-6 p-5">
            <div className="flex items-center justify-between text-sm">
              <span className="font-medium">{fmtBytes(data.usage.usedBytes)} of {fmtBytes(data.usage.limitBytes)} used</span>
              <span className="text-ink-mute">{data.usage.count} file{data.usage.count === 1 ? '' : 's'}</span>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-canvas" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
              <div className="h-full rounded-full bg-brand-500" style={{ width: `${pct}%` }} />
            </div>
          </Card>
        )
      )}

      {data && !data.items.length && !locked && (
        <Empty icon={<FolderLock />} title="No documents yet" action={<Button onClick={() => setOpen(true)}><Upload className="h-4 w-4" /> Upload your first file</Button>}>
          Start with your transcript and IELTS or TOEFL report; almost every application asks for them. PDF, JPG, PNG or Word, up to 10 MB each.
        </Empty>
      )}

      <div className="space-y-6">
        {groups.map(([k, list]) => (
          <Card key={k} className="p-5">
            <h2 className="mb-3 font-semibold">{KINDS[k]}</h2>
            <ul className="divide-y divide-line-soft">
              {list.map((d) => (
                <li key={d.id} className="flex items-center gap-3 py-3">
                  <span className="grid h-10 w-10 place-items-center rounded-xl bg-brand-50 text-brand-600">{d.mimeType.startsWith('image/') ? <ImageIcon className="h-5 w-5" /> : <FileText className="h-5 w-5" />}</span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{d.title}</p>
                    <p className="text-xs text-ink-mute">{d.fileName} · {fmtBytes(d.sizeBytes)} · added {fmtDate(d.createdAt)}</p>
                  </div>
                  <Badge tone="gray">{d.mimeType.split('/').pop()?.replace('vnd.openxmlformats-officedocument.wordprocessingml.document', 'docx')}</Badge>
                  <Button size="sm" variant="ghost" onClick={() => apiDownload(`/documents/${d.id}/file`, d.fileName).catch(() => toast('Download failed', 'error'))} aria-label={`Download ${d.title}`}><Download className="h-4 w-4" /></Button>
                  <Button size="sm" variant="ghost" onClick={() => remove(d)} aria-label={`Delete ${d.title}`}><Trash2 className="h-4 w-4" /></Button>
                </li>
              ))}
            </ul>
          </Card>
        ))}
      </div>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Upload a document"
        subtitle="PDF, JPG, PNG or Word (.docx), up to 10 MB."
        icon={<Upload className="h-5 w-5" />}
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
            <Button onClick={upload} loading={busy} disabled={!file}>Upload</Button>
          </>
        }
      >
        <div className="space-y-4">
          <ErrorNote error={err} />
          <Field label="Type of document" required>
            <Select value={kind} onChange={(e) => setKind(e.target.value)}>
              {Object.entries(KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </Select>
          </Field>
          <Field label="Name" optional hint="Defaults to the file name, e.g. “BUET transcript (official)”.">
            <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} />
          </Field>
          <Field label="File" required>
            <input ref={inputRef} type="file" accept=".pdf,.jpg,.jpeg,.png,.docx" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="block w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-brand-50 file:px-3 file:py-2 file:text-brand-700" />
          </Field>
          {file && file.size > 10 * 1024 * 1024 && <p className="text-sm text-red-600">This file is {fmtBytes(file.size)}. The limit is 10 MB; compress the PDF or scan at a lower resolution.</p>}
        </div>
      </Modal>
    </div>
  );
}
