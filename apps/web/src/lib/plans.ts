import type { Plan } from './types';

/**
 * Plan marketing copy. Prices, limits and gateway availability come from
 * GET /payments/plans; only wording lives here. Rows marked `enforced` are
 * checked by the API (PlanGuard / application cap) — keep them in sync with
 * apps/api/src/common/plans.ts.
 */
export interface PlanCopy {
  plan: Plan;
  name: string;
  tagline: string;
  for: string;
  includesLabel: string;
  highlights: string[];
}

export const PLAN_COPY: Record<Plan, PlanCopy> = {
  FREE: {
    plan: 'FREE',
    name: 'Free',
    tagline: 'Explore programmes, professors and scholarships',
    for: 'For getting started',
    includesLabel: 'Includes',
    highlights: ['Track up to 3 applications', 'Search every university, programme and researcher', 'Scholarship list with deadline reminders', 'SOP, CV and email templates with an instant check', 'Fee, funding and offer comparison in taka'],
  },
  STARTER: {
    plan: 'STARTER',
    name: 'Starter',
    tagline: 'Run a focused application season',
    for: 'For serious applicants',
    includesLabel: 'Everything in Free, plus',
    highlights: ['Track up to 20 applications', 'Document vault (200 MB) for transcripts, test reports and passport copy', 'Priority support'],
  },
  PRO: {
    plan: 'PRO',
    name: 'Pro',
    tagline: 'Apply widely with AI help',
    for: 'For advanced planning',
    includesLabel: 'Everything in Starter, plus',
    highlights: ['Unlimited applications', 'AI email and SOP drafts, AI reviews (40 a month)', 'Recommendation requests by private link', 'Document vault (1 GB)', 'Visa date reminders'],
  },
  PREMIUM: {
    plan: 'PREMIUM',
    name: 'Premium',
    tagline: 'A counsellor beside you',
    for: 'For complete support',
    includesLabel: 'Everything in Pro, plus',
    highlights: ['One SOP review by a counsellor', 'One 30-minute strategy call', '150 AI drafts and reviews a month', 'Document vault (2 GB)', 'Priority support'],
  },
};

type Cell = boolean | string;
export interface CompareRow {
  label: string;
  values: Record<Plan, Cell>;
  enforced?: boolean;
  note?: string;
}
export const COMPARE: { group: string; rows: CompareRow[] }[] = [
  {
    group: 'Find programmes',
    rows: [
      { label: 'University, programme and researcher search', values: { FREE: true, STARTER: true, PRO: true, PREMIUM: true } },
      { label: 'Scholarships with deadline reminders', values: { FREE: true, STARTER: true, PRO: true, PREMIUM: true } },
    ],
  },
  {
    group: 'Applications',
    rows: [
      { label: 'Tracked applications', values: { FREE: '3', STARTER: '20', PRO: 'Unlimited', PREMIUM: 'Unlimited' }, enforced: true },
      { label: 'Document checklists and deadline alerts', values: { FREE: true, STARTER: true, PRO: true, PREMIUM: true } },
      { label: 'Fee, funding and offer comparison', values: { FREE: true, STARTER: true, PRO: true, PREMIUM: true } },
      { label: 'Document vault', values: { FREE: false, STARTER: '200 MB', PRO: '1 GB', PREMIUM: '2 GB' }, enforced: true },
      { label: 'Recommendation requests', values: { FREE: false, STARTER: false, PRO: true, PREMIUM: true }, enforced: true },
    ],
  },
  {
    group: 'Writing',
    rows: [
      { label: 'SOP, CV and email templates + instant check', values: { FREE: true, STARTER: true, PRO: true, PREMIUM: true } },
      { label: 'AI drafts and AI reviews', values: { FREE: false, STARTER: false, PRO: '40 / month', PREMIUM: '150 / month' }, enforced: true },
    ],
  },
  {
    group: 'Professors & outreach',
    rows: [
      { label: 'Email outreach tracker with 7-day follow-ups', values: { FREE: true, STARTER: true, PRO: true, PREMIUM: true } },
    ],
  },
  {
    group: 'After admission',
    rows: [{ label: 'Visa date reminders', values: { FREE: false, STARTER: false, PRO: true, PREMIUM: true }, enforced: true }],
  },
  {
    group: 'Help from people',
    rows: [
      { label: 'SOP review by a counsellor', values: { FREE: false, STARTER: false, PRO: false, PREMIUM: '1 included' } },
      { label: '30-minute strategy call', values: { FREE: false, STARTER: false, PRO: false, PREMIUM: '1 included' } },
      { label: 'Support', values: { FREE: 'Email', STARTER: 'Priority', PRO: 'Priority', PREMIUM: 'Priority' } },
    ],
  },
];

export interface PlansResponse {
  plans: { plan: Plan; priceBdt: number; maxApplications: number | null; visaTracking: boolean; validityDays: number | null }[];
  gateways: { id: 'bKash' | 'Nagad'; available: boolean }[];
  billing: { currency: string; periodDays: number; autoRenew: boolean };
}
export interface Subscription {
  plan: Plan;
  planExpiresAt: string | null;
  daysLeft: number | null;
  usage: { applications: number; applicationsCap: number | null };
  features: { visaTracking: boolean };
  pendingPayment: { id: string; planPurchased: Plan; paymentGateway: string; amount: number; createdAt: string } | null;
  lastPayment: { planPurchased: Plan; paymentGateway: string; amount: number; createdAt: string } | null;
}

export const perMonth = (yearly: number) => Math.round(yearly / 12);
