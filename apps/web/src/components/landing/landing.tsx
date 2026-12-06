'use client';

import { ArrowRight, BadgeCheck, GraduationCap } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { PLAN_COPY, PlansResponse } from '@/lib/plans';
import { PLAN_ORDER } from '@/lib/format';

interface Stats {
  universities: number;
  programs: number;
  professors: number;
  scholarships: number;
}

const display = { fontFamily: '"Bricolage Grotesque", Inter, system-ui, sans-serif' };
const bangla = { fontFamily: '"Hind Siliguri", "Noto Sans Bengali", system-ui, sans-serif' };
const GREEN = '#006A4E';

const n = (v?: number) => (v == null ? '—' : v >= 10_000 ? `${Math.floor(v / 1000).toLocaleString()}k+` : v.toLocaleString());

/** The route a student takes, with live counts from the directory. */
function Route({ stats }: { stats: Stats | null }) {
  // Live counts once the directory is imported; plain descriptions before that.
  const big = (stats?.programs ?? 0) >= 500;
  const stops = [
    { stage: 'Discover', title: 'Find where you fit', lines: big ? [`${n(stats?.programs)} master’s and PhD programmes`, `${n(stats?.universities)} universities in 4 countries`, `${n(stats?.scholarships)} scholarships open to Bangladeshi students`] : ['Master’s and PhD programmes from official registers', 'Universities in the US, UK, Canada and Australia', 'Scholarships open to Bangladeshi students'] },
    { stage: 'Reach out and prepare', title: 'Make your case', lines: [big ? `${n(stats?.professors)} active researchers with h-index and recent papers` : 'Active researchers with h-index and recent papers', 'SOP, CV and email drafts with instant checks', 'Referees confirm letters from one private link'] },
    { stage: 'Apply and fund', title: 'Get it submitted', lines: ['Deadlines, checklists and reminders for every application', 'Fees and funding tracked in taka', 'Offers compared by what you’d really pay each year'] },
  ];
  return (
    <ol className="relative grid gap-10 md:grid-cols-3 md:gap-6">
      <div aria-hidden className="absolute left-[11px] top-3 h-[calc(100%-24px)] w-[3px] rounded-full bg-brand-200 md:left-3 md:right-3 md:top-[11px] md:h-[3px] md:w-auto" />
      {stops.map((s, i) => (
        <li key={s.stage} className="relative pl-10 md:pl-0 md:pt-10">
          <span className="absolute left-0 top-0 grid h-[25px] w-[25px] place-items-center rounded-full border-[3px] border-brand-600 bg-white text-[11px] font-bold text-brand-700">{i + 1}</span>
          <p className="text-sm font-medium text-brand-700">{s.stage}</p>
          <p className="mt-1 text-2xl font-semibold tracking-tight text-ink" style={display}>{s.title}</p>
          <ul className="mt-3 space-y-1.5 text-[15px] text-ink-soft">
            {s.lines.map((l) => <li key={l}>{l}</li>)}
          </ul>
        </li>
      ))}
      <li className="relative pl-10 text-sm text-ink-mute md:col-span-3 md:pl-0">Stops before the visa: once you accept an offer, you take it from there with your university’s visa letter.</li>
    </ol>
  );
}

export function Landing() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [plans, setPlans] = useState<PlansResponse | null>(null);
  useEffect(() => {
    api<Stats>('/public/stats').then(setStats).catch(() => null);
    api<PlansResponse>('/payments/plans').then(setPlans).catch(() => null);
  }, []);
  const price = (p: string) => plans?.plans.find((x) => x.plan === p)?.priceBdt;

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
        <Link href="/" className="flex items-center gap-2 text-lg font-semibold" style={display}>
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-brand-600 text-white"><GraduationCap className="h-5 w-5" /></span>
          HigherStudy
        </Link>
        <nav className="flex items-center gap-2 text-sm">
          <a href="#pricing" className="hidden rounded-xl px-3 py-2 text-ink-soft hover:text-ink sm:block">Pricing</a>
          <a href="#sources" className="hidden rounded-xl px-3 py-2 text-ink-soft hover:text-ink sm:block">Where our data comes from</a>
          <Link href="/login" className="rounded-xl px-3 py-2 font-medium text-ink-soft hover:text-ink">Log in</Link>
          <Link href="/register" className="rounded-xl bg-brand-600 px-4 py-2 font-medium text-white hover:bg-brand-700">Sign up free</Link>
        </nav>
      </header>

      <main>
        <section className="mx-auto max-w-6xl px-6 pb-16 pt-14 md:pt-20">
          <p className="text-lg text-brand-700" style={bangla} lang="bn">বিদেশে উচ্চশিক্ষা, শুরু থেকে আবেদন পর্যন্ত</p>
          <h1 className="mt-3 max-w-4xl text-[44px] font-bold leading-[1.02] tracking-[-0.02em] md:text-[76px]" style={display}>
            Apply abroad on your own, with the facts in front of you.
          </h1>
          <p className="mt-6 max-w-2xl text-lg leading-relaxed text-ink-soft">
            Real programmes, researchers and scholarships in the US, UK, Canada and Australia, and every step of your application in one place. Built for students in Bangladesh, priced in taka, paid with bKash or Nagad.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Link href="/register" className="inline-flex h-12 items-center gap-2 rounded-xl bg-brand-600 px-6 text-[15px] font-medium text-white hover:bg-brand-700 focus:outline-none focus-visible:ring-4 focus-visible:ring-brand-100">
              Create a free account <ArrowRight className="h-4 w-4" />
            </Link>
            <span className="text-sm text-ink-mute">Free plan, no card needed.</span>
          </div>
        </section>

        <section className="border-y border-line bg-white">
          <div className="mx-auto max-w-6xl px-6 py-16">
            <h2 className="mb-10 max-w-xl text-3xl font-semibold tracking-tight" style={display}>One route, from first search to submitted application</h2>
            <Route stats={stats} />
          </div>
        </section>

        <section id="sources" className="mx-auto max-w-6xl px-6 py-16">
          <h2 className="max-w-xl text-3xl font-semibold tracking-tight" style={display}>Where our data comes from</h2>
          <p className="mt-3 max-w-2xl text-ink-soft">Every university, programme and researcher shows its source. Nothing is scraped from agents’ websites or guessed.</p>
          <dl className="mt-8 grid gap-x-10 gap-y-6 md:grid-cols-2">
            {[
              ['Universities and researchers', 'OpenAlex and the Research Organization Registry (ROR), open scholarly databases used by libraries and funders.'],
              ['US programmes', 'College Scorecard from the U.S. Department of Education: every master’s and doctoral programme reported by each university.'],
              ['Australian courses', 'CRICOS, the Australian Government register of courses for international students, with fees and duration.'],
              ['UK and Canada', 'Checked against the Office for Students register and Canada’s Designated Learning Institutions list; programme details added by our team.'],
              ['Scholarships', 'Official pages of Chevening, the Commonwealth Scholarship Commission, Fulbright, Australia Awards and others, checked each cycle.'],
              ['Your documents', 'Stored privately for you alone. Referees’ letters go straight to universities; we never see them.'],
            ].map(([t, d]) => (
              <div key={t} className="flex gap-3">
                <BadgeCheck className="mt-0.5 h-5 w-5 shrink-0" style={{ color: GREEN }} />
                <div>
                  <dt className="font-semibold">{t}</dt>
                  <dd className="mt-1 text-[15px] text-ink-soft">{d}</dd>
                </div>
              </div>
            ))}
          </dl>
        </section>

        <section id="pricing" className="border-t border-line bg-white">
          <div className="mx-auto max-w-6xl px-6 py-16">
            <h2 className="text-3xl font-semibold tracking-tight" style={display}>Pricing in taka, for a whole year</h2>
            <p className="mt-3 max-w-2xl text-ink-soft">One payment covers 12 months. No automatic renewal. Start free and upgrade when your application season begins.</p>
            <div className="mt-8 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
              {PLAN_ORDER.map((p) => {
                const c = PLAN_COPY[p];
                const v = price(p);
                return (
                  <div key={p} className={`flex flex-col rounded-card border p-6 ${p === 'PRO' ? 'border-brand-300 bg-brand-25' : 'border-line'}`}>
                    <p className="font-semibold">{c.name}</p>
                    <p className="mt-1 text-sm text-ink-mute">{c.tagline}</p>
                    <p className="mt-4 text-3xl font-semibold tabular-nums" style={display}>{v == null ? '—' : v === 0 ? 'Free' : `৳${v.toLocaleString('en-US')}`}<span className="text-sm font-normal text-ink-mute">{v ? ' / year' : ''}</span></p>
                    <ul className="mt-4 space-y-2 text-sm text-ink-soft">
                      {c.highlights.map((h) => <li key={h}>{h}</li>)}
                    </ul>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      </main>

      <footer className="mx-auto max-w-6xl px-6 py-10 text-xs leading-relaxed text-ink-mute">
        <p>HigherStudy helps you research and manage applications. We are not a university, an admissions agent or a visa service, and we can’t guarantee admission or funding. Always confirm fees, deadlines and requirements on the university’s own website.</p>
        <p className="mt-2">Data: OpenAlex (CC0), ROR (CC0), U.S. Department of Education College Scorecard, CRICOS © Commonwealth of Australia (CC BY). © {new Date().getFullYear()} HigherStudy.</p>
      </footer>
    </div>
  );
}
