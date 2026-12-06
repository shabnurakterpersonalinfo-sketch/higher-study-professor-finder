'use client';

import { ChevronLeft, Info, Scale, Wallet } from 'lucide-react';
import Link from 'next/link';
import { Badge, Card, Empty, ErrorNote, PageHeader, Spinner, StatCard } from '@/components/ui';
import { useApi } from '@/lib/api';
import { APP, fmtDate, fmtLakh, fmtMoney } from '@/lib/format';
import type { AppStatus } from '@/lib/types';

interface Costs {
  fees: { paidBdt: number; pendingBdt: number; waived: number; unknown: number };
  offers: {
    id: string;
    status: AppStatus;
    program: string;
    degreeLevel: string;
    university: string;
    country: string;
    currency: string | null;
    tuitionPerYear: number | null;
    tuitionFromOffer: boolean;
    livingCostPerYear: number | null;
    fundingType: string | null;
    fundingAmountPerYear: number | null;
    netPerYear: number | null;
    netPerYearBdt: number | null;
    offerDeadline: string | null;
  }[];
  rates: Record<string, number>;
  ratesNote: string;
}

const FUNDING: Record<string, string> = { SCHOLARSHIP: 'Scholarship', ASSISTANTSHIP: 'Assistantship', FELLOWSHIP: 'Fellowship', TUITION_WAIVER: 'Tuition waiver', NONE: 'None' };

export default function CostsPage() {
  const { data, error, loading } = useApi<Costs>('/applications/costs');
  return (
    <div>
      <Link href="/applications" className="mb-4 flex items-center gap-1 text-sm text-brand-700"><ChevronLeft className="h-4 w-4" /> Applications</Link>
      <PageHeader title="Costs and offers" subtitle="What you’ve spent on application fees, and what each offer really costs per year after funding." />
      <ErrorNote error={error} />
      {loading && !data ? (
        <Spinner />
      ) : data && (
        <>
          <div className="mb-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Application fees paid" value={fmtLakh(data.fees.paidBdt).replace('≈ ', '')} icon={<Wallet className="h-5 w-5" />} tone="indigo" />
            <StatCard label="Fees still to pay" value={fmtLakh(data.fees.pendingBdt).replace('≈ ', '')} icon={<Wallet className="h-5 w-5" />} tone="amber" />
            <StatCard label="Fees waived" value={data.fees.waived} icon={<Wallet className="h-5 w-5" />} tone="green" />
            <StatCard label="Fee not entered" value={data.fees.unknown} sub="Add it in each application" icon={<Info className="h-5 w-5" />} tone="gray" />
          </div>

          <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold"><Scale className="h-5 w-5 text-brand-600" /> Compare offers</h2>
          {!data.offers.length ? (
            <Empty icon={<Scale />} title="No offers or interviews yet">
              When an application moves to Interview or Accepted, it appears here. Add tuition, living costs and funding from the offer letter to compare them.
            </Empty>
          ) : (
            <Card className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-sm">
                <thead className="bg-brand-25 text-left text-ink-mute">
                  <tr>
                    <th className="px-5 py-3 font-medium">Offer</th>
                    <th className="px-5 py-3 font-medium text-right">Tuition / year</th>
                    <th className="px-5 py-3 font-medium text-right">Living / year</th>
                    <th className="px-5 py-3 font-medium text-right">Funding / year</th>
                    <th className="px-5 py-3 font-medium text-right">You pay / year</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-soft">
                  {data.offers.map((o, i) => (
                    <tr key={o.id} className={i === 0 && o.netPerYearBdt != null ? 'bg-emerald-50/40' : ''}>
                      <td className="px-5 py-4">
                        <p className="font-medium">{o.university}</p>
                        <p className="text-ink-mute">{o.program} · {o.country}</p>
                        <div className="mt-1 flex flex-wrap gap-1.5">
                          <Badge tone={APP[o.status].tone}>{APP[o.status].label}</Badge>
                          {i === 0 && o.netPerYearBdt != null && <Badge tone="green">Lowest cost</Badge>}
                          {o.offerDeadline && <Badge tone="orange">Reply by {fmtDate(o.offerDeadline)}</Badge>}
                        </div>
                      </td>
                      <td className="px-5 py-4 text-right tabular-nums">
                        {fmtMoney(o.tuitionPerYear, o.currency)}
                        {o.tuitionPerYear != null && !o.tuitionFromOffer && <p className="text-xs text-ink-faint">published fee</p>}
                      </td>
                      <td className="px-5 py-4 text-right tabular-nums">{fmtMoney(o.livingCostPerYear, o.currency)}</td>
                      <td className="px-5 py-4 text-right tabular-nums">
                        {o.fundingAmountPerYear ? `− ${fmtMoney(o.fundingAmountPerYear, o.currency)}` : '—'}
                        {o.fundingType && <p className="text-xs text-ink-faint">{FUNDING[o.fundingType] ?? o.fundingType}</p>}
                      </td>
                      <td className="px-5 py-4 text-right">
                        <p className="font-semibold tabular-nums">{fmtMoney(o.netPerYear, o.currency)}</p>
                        <p className="text-xs text-ink-mute">{fmtLakh(o.netPerYearBdt)}</p>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          )}
          <p className="mt-4 text-xs text-ink-faint">
            {data.ratesNote} Rates used: {Object.entries(data.rates).filter(([c]) => c !== 'BDT').map(([c, r]) => `1 ${c} = ${r} BDT`).join(', ')}.
          </p>
        </>
      )}
    </div>
  );
}
