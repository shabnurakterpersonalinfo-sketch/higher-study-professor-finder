/**
 * Pure parsers: provider payload → rows we store. No I/O, so every format
 * assumption is pinned by a unit test against a real sample (parsers.spec.ts).
 */
import { parseCsvTable } from '../common/csv';
import { normalizeList } from '../common/derive';
import { COUNTRY_NAME, CountryCode, displayLocation, lastPathSegment, normalizeUrl, stripParenthetical, TARGET_COUNTRIES, tidyTitle, usStateCode } from './match';

// ================================================================ OpenAlex

export interface OAInstitution {
  id: string;
  ror?: string | null;
  display_name: string;
  country_code?: string | null;
  type?: string | null;
  homepage_url?: string | null;
  works_count?: number;
  cited_by_count?: number;
  summary_stats?: { h_index?: number };
  geo?: { city?: string | null; region?: string | null; country_code?: string | null };
}

export interface UniversityRow {
  openalexId: string;
  rorId: string | null;
  name: string;
  countryCode: CountryCode;
  country: string;
  city: string | null;
  state: string | null;
  location: string;
  website: string | null;
  worksCount: number | null;
  citedByCount: number | null;
  hIndex: number | null;
}

const isTarget = (cc: string | null | undefined): cc is CountryCode => !!cc && (TARGET_COUNTRIES as readonly string[]).includes(cc);

export function parseOpenAlexInstitution(i: OAInstitution): UniversityRow | null {
  const cc = (i.country_code ?? i.geo?.country_code ?? '').toUpperCase();
  const id = lastPathSegment(i.id);
  if (!isTarget(cc) || !id || !i.display_name) return null;
  const city = i.geo?.city?.trim() || null;
  const region = i.geo?.region?.trim() || null;
  return {
    openalexId: id,
    rorId: lastPathSegment(i.ror),
    name: i.display_name.trim(),
    countryCode: cc,
    country: COUNTRY_NAME[cc],
    city,
    state: cc === 'US' ? usStateCode(region) : region,
    location: displayLocation(cc, city, region),
    website: normalizeUrl(i.homepage_url),
    worksCount: i.works_count ?? null,
    citedByCount: i.cited_by_count ?? null,
    hIndex: i.summary_stats?.h_index ?? null,
  };
}

export interface OAAuthor {
  id: string;
  orcid?: string | null;
  display_name: string;
  works_count?: number;
  cited_by_count?: number;
  summary_stats?: { h_index?: number; i10_index?: number };
  topics?: { display_name: string; count?: number; subfield?: { display_name?: string }; field?: { display_name?: string } }[];
  counts_by_year?: { year: number; works_count: number }[];
}

export interface ProfessorRow {
  openalexId: string;
  orcid: string | null;
  name: string;
  department: string | null;
  researchAreas: string[];
  hIndex: number | null;
  i10Index: number | null;
  citationCount: number | null;
  worksCount: number | null;
  recentWorksCount: number;
  lastActiveYear: number | null;
}

export interface AuthorFilter {
  /** Calendar year "now" (injected for tests). */
  year: number;
  /** Works needed in the last 3 calendar years (this year and the two before). Default 2. */
  minRecentWorks?: number;
  minHIndex?: number;
}

/**
 * OpenAlex authors include students, postdocs and people who have left or died.
 * We keep researchers with an h-index floor who published recently: a proxy
 * for "faculty who could supervise you now". The UI calls them researchers
 * unless an admin confirms the academic rank.
 */
export function parseOpenAlexAuthor(a: OAAuthor, f: AuthorFilter): ProfessorRow | null {
  const id = lastPathSegment(a.id);
  if (!id || !a.display_name) return null;
  const years = a.counts_by_year ?? [];
  const recent = years.filter((y) => y.year >= f.year - 2).reduce((s, y) => s + (y.works_count || 0), 0);
  const active = years.filter((y) => y.works_count > 0).map((y) => y.year);
  const h = a.summary_stats?.h_index ?? null;
  if (recent < (f.minRecentWorks ?? 2)) return null;
  if (f.minHIndex && (h ?? 0) < f.minHIndex) return null;

  const topics = (a.topics ?? []).slice().sort((x, y) => (y.count ?? 0) - (x.count ?? 0));
  const fieldCounts = new Map<string, number>();
  for (const t of topics) {
    const fld = t.field?.display_name;
    if (fld) fieldCounts.set(fld, (fieldCounts.get(fld) ?? 0) + (t.count ?? 1));
  }
  const department = [...fieldCounts.entries()].sort((x, y) => y[1] - x[1])[0]?.[0] ?? null;
  const areas = normalizeList([...topics.slice(0, 5).map((t) => t.display_name), ...topics.slice(0, 3).map((t) => t.subfield?.display_name ?? '')].filter(Boolean)).slice(0, 8);

  return {
    openalexId: id,
    orcid: lastPathSegment(a.orcid),
    name: a.display_name.trim(),
    department,
    researchAreas: areas,
    hIndex: h,
    i10Index: a.summary_stats?.i10_index ?? null,
    citationCount: a.cited_by_count ?? null,
    worksCount: a.works_count ?? null,
    recentWorksCount: recent,
    lastActiveYear: active.length ? Math.max(...active) : null,
  };
}

// ================================================================ College Scorecard (US)

export interface ScorecardSchool {
  id: number;
  'school.name'?: string;
  'school.city'?: string;
  'school.state'?: string;
  'school.school_url'?: string;
  latest?: { programs?: { cip_4_digit?: ScorecardProgram[] } };
  'latest.programs.cip_4_digit'?: ScorecardProgram[];
}
interface ScorecardProgram {
  code?: string;
  title?: string;
  credential?: { level?: number; title?: string };
}

export interface ScorecardRow {
  unitId: string;
  name: string;
  city: string | null;
  state: string | null;
  website: string | null;
  programs: { externalId: string; programName: string; field: string; cipCode: string; degreeLevel: 'MS' | 'PhD' }[];
}

/** Credential level 5 = master's, 6 = doctoral (College Scorecard data dictionary). */
export function parseScorecardSchool(s: ScorecardSchool): ScorecardRow | null {
  const name = s['school.name']?.trim();
  if (!s.id || !name) return null;
  const list = s['latest.programs.cip_4_digit'] ?? s.latest?.programs?.cip_4_digit ?? [];
  const seen = new Set<string>();
  const programs: ScorecardRow['programs'] = [];
  for (const p of list) {
    const level = p.credential?.level;
    if ((level !== 5 && level !== 6) || !p.code || !p.title) continue;
    const externalId = `scorecard:${s.id}:${p.code}:${level}`;
    if (seen.has(externalId)) continue;
    seen.add(externalId);
    const field = tidyTitle(p.title);
    programs.push({
      externalId,
      field,
      cipCode: p.code,
      degreeLevel: level === 5 ? 'MS' : 'PhD',
      programName: level === 5 ? `Master's in ${field}` : `PhD in ${field}`,
    });
  }
  return {
    unitId: String(s.id),
    name,
    city: s['school.city']?.trim() || null,
    state: s['school.state']?.trim() || null,
    website: normalizeUrl(s['school.school_url']),
    programs,
  };
}

// ================================================================ CRICOS (Australia)

/** Header lookup that tolerates case, spacing and punctuation changes between releases. */
function columnFinder(header: string[]) {
  const norm = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, '');
  const idx = new Map(header.map((h) => [norm(h), h] as const));
  return (...names: string[]) => {
    for (const n of names) {
      const h = idx.get(norm(n));
      if (h) return h;
    }
    return null;
  };
}

const money = (v: string | undefined) => {
  if (!v) return null;
  const n = Number(v.replace(/[$,\s]/g, ''));
  return Number.isFinite(n) && n > 0 ? n : null;
};

export interface CricosInstitution {
  providerCode: string;
  name: string;
  tradingName: string | null;
  type: string | null;
  website: string | null;
  state: string | null;
}

export function parseCricosInstitutions(csv: string): CricosInstitution[] {
  const t = parseCsvTable(csv, 'CRICOS Institutions', { lenient: true });
  const col = columnFinder(t.header);
  const code = col('CRICOS Provider Code');
  const name = col('Institution Name');
  if (!code || !name) throw new Error('CRICOS Institutions: expected "CRICOS Provider Code" and "Institution Name" columns');
  const trading = col('Trading Name');
  const type = col('Institution Type');
  const web = col('Website');
  const state = col('Postal Address State');
  return t.rows
    .map(({ record: r }) => ({
      providerCode: r[code]?.trim(),
      name: stripParenthetical(r[name]?.trim() ?? ''),
      tradingName: (trading && r[trading]?.trim()) || null,
      type: (type && r[type]?.trim()) || null,
      website: normalizeUrl(web ? r[web] : null),
      state: (state && r[state]?.trim()) || null,
    }))
    .filter((r) => r.providerCode && r.name);
}

export interface CricosCourse {
  externalId: string;
  providerCode: string;
  programName: string;
  degreeLevel: 'MS' | 'PhD';
  studyMode: 'Coursework' | 'Research';
  field: string | null;
  durationMonths: number | null;
  tuitionPerYear: number | null;
  totalCourseCost: number | null;
}

/** Postgraduate degrees only; expired courses are skipped. Fees are AUD for the whole course. */
export function parseCricosCourses(csv: string): CricosCourse[] {
  const t = parseCsvTable(csv, 'CRICOS Courses', { lenient: true });
  const col = columnFinder(t.header);
  const need = { provider: col('CRICOS Provider Code'), code: col('CRICOS Course Code'), name: col('Course Name'), level: col('Course Level') };
  for (const [k, v] of Object.entries(need)) if (!v) throw new Error(`CRICOS Courses: missing column for ${k}`);
  const narrow = col('Field of Education 1 Narrow Field');
  const broad = col('Field of Education 1 Broad Field');
  const weeks = col('Duration (Weeks)', 'Duration Weeks');
  const tuition = col('Tuition Fee');
  const total = col('Estimated Total Course Cost');
  const expired = col('Expired');

  const out: CricosCourse[] = [];
  for (const { record: r } of t.rows) {
    if (expired && /^y/i.test(r[expired] ?? '')) continue;
    const level = r[need.level!] ?? '';
    let degreeLevel: 'MS' | 'PhD';
    let studyMode: 'Coursework' | 'Research';
    if (/^doctoral degree/i.test(level)) (degreeLevel = 'PhD'), (studyMode = 'Research');
    else if (/^masters degree/i.test(level)) (degreeLevel = 'MS'), (studyMode = /research/i.test(level) ? 'Research' : 'Coursework');
    else continue;
    const w = Number((weeks && r[weeks]) || NaN);
    const fee = money(tuition ? r[tuition] : undefined);
    const years = Number.isFinite(w) && w > 0 ? w / 52 : null;
    const fieldRaw = (narrow && r[narrow]) || (broad && r[broad]) || '';
    out.push({
      externalId: `cricos:${r[need.code!].trim()}`,
      providerCode: r[need.provider!].trim(),
      programName: r[need.name!].trim(),
      degreeLevel,
      studyMode,
      field: fieldRaw.replace(/^\d+\s*-\s*/, '').trim() || null,
      durationMonths: years ? Math.round(years * 12) : null,
      tuitionPerYear: fee && years ? Math.round(fee / Math.max(years, 1)) : fee,
      totalCourseCost: money(total ? r[total] : undefined),
    });
  }
  return out;
}

// ================================================================ registers (OfS, IRCC DLI, …)

export interface RegisterEntry {
  name: string;
  ref: string | null;
}

/**
 * A register list from a CSV export or a pasted HTML table. The name column is
 * the first header that looks like a name ("Provider name", "Name of institution",
 * "Institution"…); the reference column is an id ("UKPRN", "DLI number"…) if present.
 */
export function parseRegister(text: string): RegisterEntry[] {
  const csv = /<table/i.test(text) ? htmlTableToCsv(text) : text;
  const t = parseCsvTable(csv, 'register', { lenient: true });
  const nameCol = t.header.find((h) => /(provider|institution|school|organi[sz]ation)?\s*name|^institution$|^provider$/i.test(h) && !/trading|former|legal/i.test(h)) ?? t.header[0];
  const refCol = t.header.find((h) => /ukprn|dli|number|code|\bid\b/i.test(h) && h !== nameCol) ?? null;
  return t.rows
    .map(({ record: r }) => ({ name: stripParenthetical(r[nameCol] ?? '').trim(), ref: refCol ? (r[refCol] ?? '').trim() || null : null }))
    .filter((e) => e.name.length > 2);
}

/** Minimal HTML table → CSV (header from the first row with th/td). Good enough for register pages. */
export function htmlTableToCsv(html: string): string {
  const rows = [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((m) =>
    [...m[1].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((c) =>
      c[1].replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ').replace(/&#39;|&rsquo;/g, "'").replace(/\s+/g, ' ').trim(),
    ),
  );
  const width = Math.max(0, ...rows.map((r) => r.length));
  return rows
    .filter((r) => r.length === width && width > 0)
    .map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(','))
    .join('\n');
}
