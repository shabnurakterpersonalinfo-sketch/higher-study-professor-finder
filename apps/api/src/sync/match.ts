/**
 * Shared helpers for matching records across datasets.
 */

export const TARGET_COUNTRIES = ['US', 'GB', 'CA', 'AU'] as const;
export type CountryCode = (typeof TARGET_COUNTRIES)[number];

export const COUNTRY_NAME: Record<CountryCode, string> = {
  US: 'United States',
  GB: 'United Kingdom',
  CA: 'Canada',
  AU: 'Australia',
};

export const CURRENCY: Record<CountryCode, string> = { US: 'USD', GB: 'GBP', CA: 'CAD', AU: 'AUD' };

const US_STATE_ABBR: Record<string, string> = {
  alabama: 'AL', alaska: 'AK', arizona: 'AZ', arkansas: 'AR', california: 'CA', colorado: 'CO', connecticut: 'CT',
  delaware: 'DE', 'district of columbia': 'DC', florida: 'FL', georgia: 'GA', hawaii: 'HI', idaho: 'ID', illinois: 'IL',
  indiana: 'IN', iowa: 'IA', kansas: 'KS', kentucky: 'KY', louisiana: 'LA', maine: 'ME', maryland: 'MD',
  massachusetts: 'MA', michigan: 'MI', minnesota: 'MN', mississippi: 'MS', missouri: 'MO', montana: 'MT',
  nebraska: 'NE', nevada: 'NV', 'new hampshire': 'NH', 'new jersey': 'NJ', 'new mexico': 'NM', 'new york': 'NY',
  'north carolina': 'NC', 'north dakota': 'ND', ohio: 'OH', oklahoma: 'OK', oregon: 'OR', pennsylvania: 'PA',
  'rhode island': 'RI', 'south carolina': 'SC', 'south dakota': 'SD', tennessee: 'TN', texas: 'TX', utah: 'UT',
  vermont: 'VT', virginia: 'VA', washington: 'WA', 'west virginia': 'WV', wisconsin: 'WI', wyoming: 'WY',
  'puerto rico': 'PR',
};

/** "New Jersey" → "NJ"; already-abbreviated values pass through. */
export function usStateCode(region: string | null | undefined): string | null {
  if (!region) return null;
  const t = region.trim();
  if (/^[A-Z]{2}$/.test(t)) return t;
  return US_STATE_ABBR[t.toLowerCase()] ?? null;
}

/**
 * Institution-name key used to match the same university across datasets.
 * "The University of Oxford" = "University of Oxford" = "University of Oxford, The"; "A & M" = "A and M".
 * MUST match the SQL function hs_norm_institution() (migration 20261206000000_launch).
 */
export function normInstitution(name: string): string {
  return name
    .replace(/&/g, ' and ')
    .toLowerCase()
    .replace(/,\s*the\s*$/, '')
    .replace(/^the\s+/, '')
    .replace(/[^a-z0-9]+/g, '');
}

/** CRICOS appends a campus or short name: "Macquarie University (Macquarie)" → "Macquarie University". */
export function stripParenthetical(name: string): string {
  return name.replace(/\s*\([^)]*\)\s*$/, '').trim();
}

/** "www.aamu.edu/" → "https://www.aamu.edu". */
export function normalizeUrl(u: string | null | undefined): string | null {
  if (!u) return null;
  let t = u.trim();
  if (!t) return null;
  if (!/^https?:\/\//i.test(t)) t = `https://${t}`;
  return t.replace(/\/+$/, '');
}

/** "https://openalex.org/I40120149" → "I40120149"; "https://ror.org/052gg0110" → "052gg0110". */
export const lastPathSegment = (u: string | null | undefined) => (u ? u.trim().replace(/\/+$/, '').split('/').pop() || null : null);

/** "Computer Science." → "Computer Science". */
export const tidyTitle = (t: string) => t.trim().replace(/\.+$/, '').replace(/\s+/g, ' ');

/** Display location in the format the seed uses: "Hoboken, NJ" in the US, "Oxford, England" elsewhere. */
export function displayLocation(cc: CountryCode, city: string | null, region: string | null): string {
  const r = cc === 'US' ? usStateCode(region) ?? region : region;
  return [city, r].filter(Boolean).join(', ') || COUNTRY_NAME[cc];
}
