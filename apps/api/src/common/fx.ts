/**
 * Approximate BDT exchange rates for comparing costs across countries.
 * Override with FX_RATES_BDT='{"USD":122,"GBP":155,...}'. The UI labels every
 * converted figure as approximate and shows the original currency beside it.
 */
const DEFAULT_RATES: Record<string, number> = { BDT: 1, USD: 122, GBP: 155, CAD: 89, AUD: 80, EUR: 133 };

export function fxRates(): Record<string, number> {
  try {
    const custom = process.env.FX_RATES_BDT ? (JSON.parse(process.env.FX_RATES_BDT) as Record<string, number>) : {};
    return { ...DEFAULT_RATES, ...custom };
  } catch {
    return DEFAULT_RATES;
  }
}

export function toBdt(amount: number | null | undefined, currency: string | null | undefined): number | null {
  if (amount == null || !currency) return null;
  const r = fxRates()[currency.toUpperCase()];
  return r ? Math.round(amount * r) : null;
}

export const CURRENCIES = ['USD', 'GBP', 'CAD', 'AUD', 'EUR', 'BDT'] as const;
