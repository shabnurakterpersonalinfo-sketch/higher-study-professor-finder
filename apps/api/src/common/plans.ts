import { SubscriptionPlan } from '@prisma/client';

export const PLAN_ORDER: SubscriptionPlan[] = ['FREE', 'STARTER', 'PRO', 'PREMIUM'];

const MB = 1024 * 1024;

export const planRank = (p: SubscriptionPlan) => PLAN_ORDER.indexOf(p);

/** Matches the Purchase Plan screen. Prices in BDT. */
export const PLANS: Record<
  SubscriptionPlan,
  {
    priceBdt: number;
    maxApplications: number | null;
    visaTracking: boolean;
    validityDays: number | null;
    /** Document vault storage. 0 = no vault. */
    vaultBytes: number;
    /** AI drafts and AI reviews per calendar month. */
    aiPerMonth: number;
    recommendationRequests: boolean;
  }
> = {
  FREE: { priceBdt: 0, maxApplications: 3, visaTracking: false, validityDays: null, vaultBytes: 0, aiPerMonth: 0, recommendationRequests: false },
  STARTER: { priceBdt: 2000, maxApplications: 20, visaTracking: false, validityDays: 365, vaultBytes: 200 * MB, aiPerMonth: 0, recommendationRequests: false },
  PRO: { priceBdt: 5000, maxApplications: null, visaTracking: true, validityDays: 365, vaultBytes: 1024 * MB, aiPerMonth: 40, recommendationRequests: true },
  PREMIUM: { priceBdt: 10000, maxApplications: null, visaTracking: true, validityDays: 365, vaultBytes: 2048 * MB, aiPerMonth: 150, recommendationRequests: true },
};
