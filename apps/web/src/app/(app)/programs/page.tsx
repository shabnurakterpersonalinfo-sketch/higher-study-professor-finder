'use client';

import { BookOpen, ExternalLink, Plus, Search, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Badge, Button, Card, cx, Empty, ErrorNote, Field, Input, PageHeader, Pagination, Select, Spinner, useToast } from '@/components/ui';
import { api, ApiError, useApi } from '@/lib/api';
import { fmtLakh, fmtMoney, FUNDING, REGISTER_LABEL } from '@/lib/format';
import type { Paged, ProgramRow } from '@/lib/types';

const COUNTRIES = ['United States', 'United Kingdom', 'Canada', 'Australia'];
const BUDGETS = [
  { label: 'Any budget', value: '' },
  { label: 'Up to 15 lakh BDT a year', value: '1500000' },
  { label: 'Up to 25 lakh BDT a year', value: '2500000' },
  { label: 'Up to 40 lakh BDT a year', value: '4000000' },
  { label: 'Up to 60 lakh BDT a year', value: '6000000' },
];
const SOURCE_LABEL: Record<string, string> = { scorecard: 'US Dept. of Education', cricos: 'CRICOS', seed: 'HigherStudy research', csv: 'HigherStudy research', manual: 'HigherStudy research' };

interface Facets {
  fields: { key: string; count: number }[];
  countries: { key: string; count: number }[];
  degreeLevels: { key: string; count: number }[];
}

const empty = { q: '', countries: [] as string[], degreeLevel: '', field: '', maxTuitionBdt: '', fundingLevel: '', verifiedOnly: false };

export default function ProgramsPage() {
  const [draft, setDraft] = useState(empty);
  const [applied, setApplied] = useState(empty);
  const [sort, setSort] = useState('relevance');
  const [page, setPage] = useState(1);
  const toast = useToast();
  const facets = useApi<Facets>('/programs/facets').data;
  const body = {
    q: applied.q || undefined,
    countries: applied.countries.length ? applied.countries : undefined,
    degreeLevel: applied.degreeLevel || undefined,
    field: applied.field || undefined,
    maxTuitionBdt: applied.maxTuitionBdt ? Number(applied.maxTuitionBdt) : undefined,
    fundingLevel: applied.fundingLevel || undefined,
    verifiedOnly: applied.verifiedOnly || undefined,
    sort,
    page,
    pageSize: 15,
  };
  const { data, error, loading } = useApi<Paged<ProgramRow>>('/programs/search', { method: 'POST', json: body });
  const apply = () => (setApplied(draft), setPage(1));
  const countryCount = (c: string) => facets?.countries.find((x) => x.key === c)?.count;

  const track = async (p: ProgramRow) => {
    try {
      await api('/applications', { method: 'POST', json: { programId: p.id, status: 'NOT_STARTED' } });
      toast(`Added ${p.universityName} to your applications`);
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Could not add it', 'error');
    }
  };

  return (
    <div>
      <PageHeader
        title="Programmes"
        subtitle="Master’s and PhD programmes in the US, UK, Canada and Australia, from official sources. Tuition is shown in the local currency and in taka."
      />
      <Card className="mb-6 p-5" data-tour="programs-filters">
        <form
          className="grid gap-4 md:grid-cols-[2fr_1fr_1fr_1.3fr]"
          onSubmit={(e) => {
            e.preventDefault();
            apply();
          }}
        >
          <Field label="Subject, programme or university">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" />
              <Input className="pl-9" value={draft.q} onChange={(e) => setDraft({ ...draft, q: e.target.value })} placeholder="e.g. computer science, public health" list="program-fields" />
              <datalist id="program-fields">{facets?.fields.slice(0, 40).map((f) => <option key={f.key} value={f.key} />)}</datalist>
            </div>
          </Field>
          <Field label="Degree">
            <Select value={draft.degreeLevel} onChange={(e) => setDraft({ ...draft, degreeLevel: e.target.value })}>
              <option value="">Master’s or PhD</option>
              <option value="MS">Master’s</option>
              <option value="PhD">PhD</option>
            </Select>
          </Field>
          <Field label="Funding">
            <Select value={draft.fundingLevel} onChange={(e) => setDraft({ ...draft, fundingLevel: e.target.value })}>
              <option value="">Any</option>
              <option value="GUARANTEED">Guaranteed</option>
              <option value="AVAILABLE">Assistantships available</option>
            </Select>
          </Field>
          <Field label="Yearly tuition">
            <Select value={draft.maxTuitionBdt} onChange={(e) => setDraft({ ...draft, maxTuitionBdt: e.target.value })}>
              {BUDGETS.map((b) => <option key={b.value} value={b.value}>{b.label}</option>)}
            </Select>
          </Field>
          <div className="flex flex-wrap items-center gap-2 md:col-span-3">
            {COUNTRIES.map((c) => (
              <button
                type="button"
                key={c}
                onClick={() => setDraft((d) => ({ ...d, countries: d.countries.includes(c) ? d.countries.filter((x) => x !== c) : [...d.countries, c] }))}
                className={cx('rounded-full px-3 py-1 text-[13px] ring-1', draft.countries.includes(c) ? 'bg-brand-50 text-brand-700 ring-brand-200' : 'bg-white text-ink-soft ring-line hover:ring-slate-300')}
              >
                {c} {countryCount(c) != null && <span className="text-ink-faint">{countryCount(c)?.toLocaleString()}</span>}
              </button>
            ))}
            <label className="ml-2 flex items-center gap-2 text-sm text-ink-soft">
              <input type="checkbox" checked={draft.verifiedOnly} onChange={(e) => setDraft({ ...draft, verifiedOnly: e.target.checked })} /> On an official register
            </label>
          </div>
          <Button type="submit" className="self-end">Search</Button>
        </form>
      </Card>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-ink-mute">{data ? `${data.total.toLocaleString()} programmes` : ' '}</p>
        <label className="flex items-center gap-2 text-sm text-ink-mute">
          Sort by
          <Select value={sort} onChange={(e) => (setSort(e.target.value), setPage(1))} className="w-44">
            <option value="relevance">Best match</option>
            <option value="tuition">Lowest tuition</option>
            <option value="university">University</option>
            <option value="name">Programme name</option>
          </Select>
        </label>
      </div>

      <ErrorNote error={error} />
      {loading && !data ? (
        <Spinner />
      ) : !data?.items.length ? (
        <Empty icon={<BookOpen />} title="No programmes match">Try another subject, a higher budget or more countries.</Empty>
      ) : (
        <Card className={cx('divide-y divide-line-soft', loading && 'opacity-60')}>
          {data.items.map((p, i) => (
            <div key={p.id} className="grid gap-4 p-5 md:grid-cols-[1fr_190px_180px]" data-tour={i === 0 ? 'program-row' : undefined}>
              <div className="min-w-0">
                <p className="font-semibold text-ink">{p.programName}</p>
                <Link href={`/universities/${p.universityId}`} className="text-sm text-brand-700 hover:underline">{p.universityName}</Link>
                <span className="text-sm text-ink-mute"> · {p.universityLocation}, {p.universityCountry}</span>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <Badge tone="indigo">{p.degreeLevel === 'MS' ? 'Master’s' : p.degreeLevel}</Badge>
                  {p.studyMode && <Badge tone="gray">{p.studyMode}</Badge>}
                  {p.durationMonths && <Badge tone="gray">{p.durationMonths % 12 === 0 ? `${p.durationMonths / 12} year${p.durationMonths > 12 ? 's' : ''}` : `${p.durationMonths} months`}</Badge>}
                  {p.fundingLevel && <Badge tone={FUNDING[p.fundingLevel].tone}>{FUNDING[p.fundingLevel].label}</Badge>}
                  {p.universityRegisters.map((r) => <Badge key={r} tone="green" className="gap-1"><ShieldCheck className="h-3 w-3" />{REGISTER_LABEL[r] ?? r}</Badge>)}
                </div>
                <p className="mt-2 text-xs text-ink-faint">Source: {SOURCE_LABEL[p.source] ?? p.source}{p.field ? ` · Field: ${p.field}` : ''}</p>
              </div>
              <div className="text-sm">
                <p className="text-ink-mute">Tuition per year</p>
                {p.tuitionPerYear ? (
                  <>
                    <p className="font-semibold tabular-nums">{fmtMoney(p.tuitionPerYear, p.tuitionCurrency)}</p>
                    <p className="text-xs text-ink-mute">{fmtLakh(p.tuitionPerYearBdt)}</p>
                  </>
                ) : (
                  <p className="text-ink-faint">Check the university page</p>
                )}
                {p.deadlineDate && <p className="mt-1 text-xs text-ink-mute">Deadline: {p.deadlineDate}</p>}
              </div>
              <div className="flex flex-col gap-2">
                <Button size="sm" className="whitespace-nowrap" onClick={() => track(p)}><Plus className="h-4 w-4" /> Track application</Button>
                {p.catalogLink && (
                  <a href={p.catalogLink} target="_blank" rel="noreferrer">
                    <Button size="sm" variant="ghost" className="w-full">Official page <ExternalLink className="h-3 w-3" /></Button>
                  </a>
                )}
              </div>
            </div>
          ))}
          <div className="px-4">
            <Pagination page={page} pageSize={data.pageSize} total={data.total} onPage={setPage} noun="programmes" />
          </div>
        </Card>
      )}
      <p className="mt-6 text-xs text-ink-faint">
        US programmes: U.S. Department of Education College Scorecard. Australian courses: CRICOS, Commonwealth of Australia, licensed under Creative Commons Attribution (CC BY). Tuition in taka uses approximate exchange rates. Always confirm fees and deadlines on the university’s own page.
      </p>
    </div>
  );
}
