'use client';

import { Award, BellRing, CalendarClock, ExternalLink, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { Badge, Button, Card, Empty, ErrorNote, PageHeader, Segmented, Select, Spinner, useToast } from '@/components/ui';
import { api, ApiError, qs, useApi } from '@/lib/api';
import { daysFromNow, fmtDate } from '@/lib/format';
import type { Scholarship } from '@/lib/types';

const STATUS = [
  { value: 'INTERESTED', label: 'Following' },
  { value: 'APPLYING', label: 'Applying' },
  { value: 'SUBMITTED', label: 'Submitted' },
  { value: 'AWARDED', label: 'Awarded' },
  { value: 'NOT_AWARDED', label: 'Not awarded' },
];
const FUNDING = { FULL: { label: 'Fully funded', tone: 'green' as const }, PARTIAL: { label: 'Partial award', tone: 'blue' as const }, TUITION: { label: 'Tuition only', tone: 'amber' as const } };

function DeadlineLine({ s }: { s: Scholarship }) {
  const d = daysFromNow(s.deadline);
  if (s.state === 'OPEN' && d != null) {
    return (
      <p className={d <= 14 ? 'font-medium text-orange-600' : 'text-ink-soft'}>
        <CalendarClock className="mr-1 inline h-4 w-4" />Closes {fmtDate(s.deadline)} ({d} day{d === 1 ? '' : 's'} left)
      </p>
    );
  }
  if (s.state === 'CLOSED') return <p className="text-ink-mute"><CalendarClock className="mr-1 inline h-4 w-4" />Last round closed {fmtDate(s.deadline)}</p>;
  return <p className="text-ink-mute"><CalendarClock className="mr-1 inline h-4 w-4" />Dates set by each round</p>;
}

export default function ScholarshipsPage() {
  const [show, setShow] = useState<'all' | 'open' | 'tracked'>('all');
  const [country, setCountry] = useState('');
  const [degree, setDegree] = useState('');
  const toast = useToast();
  const { data, error, loading, setData } = useApi<Scholarship[]>('/scholarships' + qs({ show, country, degreeLevel: degree }));

  const setTrack = async (s: Scholarship, status: string) => {
    try {
      if (!status) {
        await api(`/scholarships/${s.id}/track`, { method: 'DELETE' });
        setData((d) => d?.map((x) => (x.id === s.id ? { ...x, myTrack: null } : x)) ?? null);
        toast(`Stopped following ${s.name}`);
      } else {
        await api(`/scholarships/${s.id}/track`, { method: 'PUT', json: { status } });
        setData((d) => d?.map((x) => (x.id === s.id ? { ...x, myTrack: { status, updatedAt: new Date().toISOString() } } : x)) ?? null);
        if (!s.myTrack) toast(`Following ${s.name}. We’ll remind you before it closes.`);
      }
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Could not save', 'error');
    }
  };

  return (
    <div>
      <PageHeader title="Scholarships" subtitle="Official scholarships open to Bangladeshi students in the US, UK, Canada and Australia. Follow one to get reminders 14, 7 and 1 day before it closes." />
      <div className="mb-6 flex flex-wrap items-center gap-3" data-tour="scholarship-filters">
        <Segmented
          value={show}
          onChange={setShow}
          options={[
            { value: 'all', label: 'All' },
            { value: 'open', label: 'Open now' },
            { value: 'tracked', label: 'Following' },
          ]}
        />
        <Select value={country} onChange={(e) => setCountry(e.target.value)} className="w-48">
          <option value="">All countries</option>
          {['United States', 'United Kingdom', 'Canada', 'Australia'].map((c) => <option key={c}>{c}</option>)}
        </Select>
        <Select value={degree} onChange={(e) => setDegree(e.target.value)} className="w-40">
          <option value="">Master’s or PhD</option>
          <option value="MS">Master’s</option>
          <option value="PhD">PhD</option>
        </Select>
      </div>
      <ErrorNote error={error} />
      {loading && !data ? (
        <Spinner />
      ) : !data?.length ? (
        <Empty icon={<Award />} title={show === 'tracked' ? 'You aren’t following any scholarships yet' : 'No scholarships match'}>
          {show === 'tracked' ? 'Follow a scholarship to see it here and get deadline reminders.' : 'Try another country or degree.'}
        </Empty>
      ) : (
        <div className="grid gap-5 lg:grid-cols-2">
          {data.map((s, i) => (
            <Card key={s.id} className="flex flex-col p-6" data-tour={i === 0 ? 'scholarship-card' : undefined}>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-lg font-semibold leading-snug">{s.name}</h3>
                  <p className="text-sm text-ink-mute">{s.provider}</p>
                </div>
                <Badge tone={FUNDING[s.fundingType].tone} className="shrink-0 whitespace-nowrap">{FUNDING[s.fundingType].label}</Badge>
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {s.countries.map((c) => <Badge key={c} tone="indigo">{c}</Badge>)}
                {s.degreeLevels.map((d) => <Badge key={d} tone="gray">{d === 'MS' ? 'Master’s' : d}</Badge>)}
                {s.cycle && <Badge tone="gray">{s.cycle}</Badge>}
              </div>
              <dl className="mt-4 space-y-2 text-sm">
                <div><dt className="inline font-medium">Covers: </dt><dd className="inline text-ink-soft">{s.coverage}</dd></div>
                <div><dt className="inline font-medium">Who can apply: </dt><dd className="inline text-ink-soft">{s.eligibility}</dd></div>
              </dl>
              <div className="mt-4 space-y-1 text-sm">
                <DeadlineLine s={s} />
                {s.deadlineNote && <p className="text-ink-mute">{s.deadlineNote}</p>}
                {s.verifiedAt && <p className="flex items-center gap-1 text-xs text-ink-faint"><ShieldCheck className="h-3 w-3" />Checked on the official page {fmtDate(s.verifiedAt)}</p>}
              </div>
              <div className="mt-auto flex flex-wrap items-center gap-2 pt-5">
                <a href={s.link} target="_blank" rel="noreferrer"><Button variant="ghost" size="sm">Official page <ExternalLink className="h-3 w-3" /></Button></a>
                {s.myTrack ? (
                  <Select value={s.myTrack.status} onChange={(e) => setTrack(s, e.target.value)} className="h-8 w-44 py-1 text-[13px]" aria-label="Your status">
                    {STATUS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                    <option value="">Stop following</option>
                  </Select>
                ) : (
                  <Button size="sm" variant="secondary" onClick={() => setTrack(s, 'INTERESTED')}><BellRing className="h-4 w-4" /> Follow</Button>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}
      <p className="mt-6 text-xs text-ink-faint">Dates and rules change every year. Always confirm on the official page before you apply.</p>
    </div>
  );
}
