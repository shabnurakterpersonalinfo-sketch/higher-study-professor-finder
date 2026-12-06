/**
 * Real-directory importers. Each run writes a DataSyncRun row (Admin → Data
 * sources) and is safe to repeat: rows are matched on external ids first
 * (OpenAlex, ROR, Scorecard UNITID, CRICOS codes), then on the normalised
 * institution name, so a re-run updates instead of duplicating.
 *
 * Nothing here overwrites what an admin typed: names, ranks and text of seed /
 * manual rows are kept; only ids, metrics and register flags are added.
 */
import { Injectable, Logger } from '@nestjs/common';
import { Prisma, University } from '@prisma/client';
import { CacheService } from '../common/cache/cache.service';
import { PrismaService } from '../common/prisma/prisma.service';
import { PoliteHttp, redact } from './http';
import { COUNTRY_NAME, CountryCode, CURRENCY, normInstitution, TARGET_COUNTRIES } from './match';
import {
  OAAuthor,
  OAInstitution,
  parseCricosCourses,
  parseCricosInstitutions,
  parseOpenAlexAuthor,
  parseOpenAlexInstitution,
  parseRegister,
  parseScorecardSchool,
  ProfessorRow,
  ScorecardSchool,
  UniversityRow,
} from './parsers';

export const SYNC_SOURCES = ['openalex-institutions', 'openalex-authors', 'scorecard', 'cricos', 'register'] as const;
export type SyncSource = (typeof SYNC_SOURCES)[number];

export const REGISTERS = {
  OFS: { country: 'GB', label: 'Office for Students Register (England)' },
  DLI: { country: 'CA', label: 'IRCC Designated Learning Institutions' },
  SCORECARD: { country: 'US', label: 'College Scorecard (US Department of Education)' },
  CRICOS: { country: 'AU', label: 'CRICOS (Australian Government)' },
} as const;
export type RegisterCode = keyof typeof REGISTERS;

export interface SyncParams {
  countries?: CountryCode[];
  /** openalex-institutions: smallest works_count to import (research-active filter). */
  minWorks?: number;
  /** openalex-authors */
  universityIds?: string[];
  maxPerInstitution?: number;
  minHIndex?: number;
  minRecentWorks?: number;
  /** register uploads */
  register?: 'OFS' | 'DLI';
  text?: string;
  /** Stop after this many pages/records (smoke tests, trial runs). */
  limit?: number;
}

type Stats = Record<string, number | string[] | string>;

@Injectable()
export class DirectorySyncService {
  private readonly log = new Logger(DirectorySyncService.name);

  /** Replaced in tests. */
  http = new PoliteHttp({ minGapMs: 120 });

  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
  ) {}

  /** Runs one importer and records it. Throws after recording a failure. */
  async run(source: SyncSource, params: SyncParams = {}, triggeredById?: string | null, runId?: string) {
    const safeParams = { ...params, text: params.text ? `${params.text.length} characters` : undefined };
    const run = runId
      ? await this.prisma.dataSyncRun.update({ where: { id: runId }, data: { status: 'RUNNING', startedAt: new Date() } })
      : await this.prisma.dataSyncRun.create({ data: { source, params: safeParams as Prisma.InputJsonValue, triggeredById: triggeredById ?? null } });
    const stats: Stats = {};
    try {
      switch (source) {
        case 'openalex-institutions':
          await this.openalexInstitutions(params, stats);
          break;
        case 'openalex-authors':
          await this.openalexAuthors(params, stats);
          break;
        case 'scorecard':
          await this.scorecard(params, stats);
          break;
        case 'cricos':
          await this.cricos(params, stats);
          break;
        case 'register':
          await this.register(params, stats);
          break;
        default:
          throw new Error(`Unknown source ${source as string}`);
      }
      await Promise.all([this.cache.invalidateUniversities(), this.cache.invalidateProfessors()]);
      return this.prisma.dataSyncRun.update({ where: { id: run.id }, data: { status: 'SUCCESS', stats, finishedAt: new Date() } });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      this.log.error(`${source} failed: ${msg}`);
      await this.prisma.dataSyncRun.update({ where: { id: run.id }, data: { status: 'FAILED', stats, error: msg.slice(0, 2000), finishedAt: new Date() } });
      throw e;
    }
  }

  // ------------------------------------------------------------------ shared

  private bump(stats: Stats, key: string, by = 1) {
    stats[key] = ((stats[key] as number) ?? 0) + by;
  }

  private note(stats: Stats, key: string, value: string, max = 50) {
    const list = ((stats[key] as string[]) ??= []);
    if (list.length < max) list.push(value);
  }

  private openalexUrl(path: string, q: Record<string, string>) {
    const u = new URL(`https://api.openalex.org/${path}`);
    for (const [k, v] of Object.entries(q)) u.searchParams.set(k, v);
    if (process.env.OPENALEX_API_KEY) u.searchParams.set('api_key', process.env.OPENALEX_API_KEY);
    if (process.env.OPENALEX_MAILTO) u.searchParams.set('mailto', process.env.OPENALEX_MAILTO);
    return u.toString();
  }

  /** Same university by external id, then by normalised name within the country (and state, when known). */
  async findUniversity(m: { openalexId?: string | null; rorId?: string | null; registerRef?: [RegisterCode, string]; names: string[]; countryCode: CountryCode; state?: string | null }) {
    if (m.openalexId) {
      const u = await this.prisma.university.findUnique({ where: { openalexId: m.openalexId } });
      if (u) return u;
    }
    if (m.rorId) {
      const u = await this.prisma.university.findUnique({ where: { rorId: m.rorId } });
      if (u) return u;
    }
    if (m.registerRef) {
      const [code, ref] = m.registerRef;
      const rows = await this.prisma.$queryRaw<University[]>`SELECT * FROM "University" WHERE "registerRefs"->>${code} = ${ref} LIMIT 1`;
      if (rows[0]) return rows[0];
    }
    const keys = [...new Set(m.names.filter(Boolean).map(normInstitution))];
    if (!keys.length) return null;
    const country = COUNTRY_NAME[m.countryCode];
    const rows = await this.prisma.$queryRaw<University[]>`
      SELECT * FROM "University"
      WHERE hs_norm_institution("name") = ANY(${keys}::text[])
        AND ("countryCode" = ${m.countryCode} OR ("countryCode" IS NULL AND "country" = ${country}))
      ORDER BY ("state" IS NOT DISTINCT FROM ${m.state ?? null}) DESC, "createdAt" ASC
      LIMIT 2`;
    // Two different universities with the same name in different states (US): only trust a state match.
    if (rows.length > 1 && m.state && rows[0].state !== m.state) return null;
    return rows[0] ?? null;
  }

  private async addRegister(u: University, code: RegisterCode, ref: string | null) {
    const refs = { ...((u.registerRefs as Record<string, string>) ?? {}) };
    if (ref) refs[code] = ref;
    const registers = [...new Set([...(u.registers ?? []), code])];
    if (registers.length === u.registers.length && JSON.stringify(refs) === JSON.stringify(u.registerRefs ?? {})) return u;
    return this.prisma.university.update({ where: { id: u.id }, data: { registers, registerRefs: refs } });
  }

  // ------------------------------------------------------------------ OpenAlex institutions

  async upsertUniversity(row: UniversityRow, stats: Stats) {
    const existing = await this.findUniversity({ openalexId: row.openalexId, rorId: row.rorId, names: [row.name], countryCode: row.countryCode, state: row.state });
    const metrics = { worksCount: row.worksCount, citedByCount: row.citedByCount, hIndex: row.hIndex, lastSyncedAt: new Date() };
    if (existing) {
      // Another row already holds these ids → the two are duplicates; leave it for the merge tool.
      const clash = await this.prisma.university.findFirst({
        where: { id: { not: existing.id }, OR: [{ openalexId: row.openalexId }, ...(row.rorId ? [{ rorId: row.rorId }] : [])] },
        select: { id: true, name: true },
      });
      if (clash) {
        this.bump(stats, 'duplicates');
        this.note(stats, 'duplicateNames', `${existing.name} / ${clash.name}`);
        return existing;
      }
      const ownRow = existing.source === 'openalex';
      const u = await this.prisma.university.update({
        where: { id: existing.id },
        data: {
          ...metrics,
          openalexId: row.openalexId,
          rorId: row.rorId,
          countryCode: row.countryCode,
          city: existing.city ?? row.city,
          website: existing.website ?? row.website,
          ...(ownRow && { name: row.name, location: row.location, state: row.state, country: row.country }),
        },
      });
      this.bump(stats, 'updated');
      return u;
    }
    const u = await this.prisma.university.create({
      data: {
        name: row.name,
        location: row.location,
        country: row.country,
        state: row.state,
        city: row.city,
        countryCode: row.countryCode,
        website: row.website,
        openalexId: row.openalexId,
        rorId: row.rorId,
        source: 'openalex',
        ...metrics,
      },
    });
    this.bump(stats, 'created');
    return u;
  }

  private async openalexInstitutions(p: SyncParams, stats: Stats) {
    const minWorks = p.minWorks ?? Number(process.env.SYNC_MIN_INSTITUTION_WORKS ?? 1000);
    for (const cc of p.countries ?? TARGET_COUNTRIES) {
      let cursor = '*';
      let pages = 0;
      while (cursor) {
        const url = this.openalexUrl('institutions', {
          filter: `country_code:${cc},type:education,works_count:>${minWorks}`,
          'per-page': '200',
          cursor,
          select: 'id,ror,display_name,country_code,type,homepage_url,works_count,cited_by_count,summary_stats,geo',
        });
        const res = await this.http.json<{ meta: { next_cursor: string | null }; results: OAInstitution[] }>(url);
        for (const i of res.results) {
          this.bump(stats, 'fetched');
          const row = parseOpenAlexInstitution(i);
          if (!row) {
            this.bump(stats, 'skipped');
            continue;
          }
          await this.upsertUniversity(row, stats);
        }
        cursor = res.meta.next_cursor ?? '';
        if (++pages >= (p.limit ?? Infinity)) break;
      }
      this.log.log(`openalex institutions ${cc}: ${JSON.stringify(stats)}`);
    }
  }

  // ------------------------------------------------------------------ OpenAlex authors

  async upsertProfessor(universityId: string, row: ProfessorRow, stats: Stats) {
    const metrics = {
      hIndex: row.hIndex,
      i10Index: row.i10Index,
      citationCount: row.citationCount,
      worksCount: row.worksCount,
      recentWorksCount: row.recentWorksCount,
      lastActiveYear: row.lastActiveYear,
      orcid: row.orcid,
      lastSyncedAt: new Date(),
    };
    const byId = await this.prisma.professor.findUnique({ where: { openalexId: row.openalexId }, select: { id: true, source: true, department: true } });
    if (byId) {
      await this.prisma.professor.update({
        where: { id: byId.id },
        data: {
          ...metrics,
          ...(byId.source === 'openalex' && { name: row.name, researchAreas: row.researchAreas, universityId, department: row.department }),
        },
      });
      this.bump(stats, 'updated');
      return;
    }
    // A seed / admin row for the same person: attach the id and metrics, keep their text.
    const [same] = await this.prisma.$queryRaw<{ id: string; department: string | null }[]>`
      SELECT "id", "department" FROM "Professor"
      WHERE "universityId" = ${universityId} AND "openalexId" IS NULL
        AND hs_norm_tag("name") = hs_norm_tag(${row.name})
      LIMIT 1`;
    if (same) {
      await this.prisma.professor.update({ where: { id: same.id }, data: { ...metrics, openalexId: row.openalexId, department: same.department ?? row.department } });
      this.bump(stats, 'linked');
      return;
    }
    await this.prisma.professor.create({
      data: {
        ...metrics,
        universityId,
        name: row.name,
        department: row.department,
        researchAreas: row.researchAreas,
        openalexId: row.openalexId,
        profileLink: row.orcid ? `https://orcid.org/${row.orcid}` : `https://openalex.org/${row.openalexId}`,
        acceptingStudents: false, // unknown until the student or an admin confirms
        source: 'openalex',
      },
    });
    this.bump(stats, 'created');
  }

  private async openalexAuthors(p: SyncParams, stats: Stats) {
    const max = p.maxPerInstitution ?? Number(process.env.SYNC_MAX_AUTHORS_PER_INSTITUTION ?? 150);
    const minH = p.minHIndex ?? 8;
    const unis = await this.prisma.university.findMany({
      where: {
        openalexId: { not: null },
        ...(p.universityIds?.length ? { id: { in: p.universityIds } } : { countryCode: { in: p.countries ?? [...TARGET_COUNTRIES] } }),
      },
      select: { id: true, name: true, openalexId: true },
      orderBy: { worksCount: { sort: 'desc', nulls: 'last' } },
      take: p.limit ?? undefined,
    });
    const year = new Date().getFullYear();
    for (const u of unis) {
      let kept = 0;
      let cursor = '*';
      let pages = 0;
      while (cursor && kept < max && pages < Math.ceil(max / 100) + 3) {
        const url = this.openalexUrl('authors', {
          filter: `last_known_institutions.id:${u.openalexId},works_count:>10,summary_stats.h_index:>${Math.max(0, minH - 1)}`,
          sort: 'cited_by_count:desc',
          'per-page': '200',
          cursor,
          select: 'id,orcid,display_name,works_count,cited_by_count,summary_stats,topics,counts_by_year',
        });
        const res = await this.http.json<{ meta: { next_cursor: string | null }; results: OAAuthor[] }>(url);
        for (const a of res.results) {
          if (kept >= max) break;
          this.bump(stats, 'fetched');
          const row = parseOpenAlexAuthor(a, { year, minHIndex: minH, minRecentWorks: p.minRecentWorks ?? 2 });
          if (!row) {
            this.bump(stats, 'inactiveOrJunior');
            continue;
          }
          await this.upsertProfessor(u.id, row, stats);
          kept++;
        }
        cursor = res.meta.next_cursor ?? '';
        pages++;
      }
      this.bump(stats, 'institutions');
    }
  }

  // ------------------------------------------------------------------ College Scorecard (US programmes)

  private async scorecard(p: SyncParams, stats: Stats) {
    const key = process.env.SCORECARD_API_KEY || 'DEMO_KEY';
    if (key === 'DEMO_KEY') this.note(stats, 'warnings', 'SCORECARD_API_KEY is not set; using DEMO_KEY (30 requests an hour).');
    const fields = 'id,school.name,school.city,school.state,school.school_url,latest.programs.cip_4_digit.code,latest.programs.cip_4_digit.title,latest.programs.cip_4_digit.credential.level';
    let page = 0;
    let total = Infinity;
    while (page * 50 < total) {
      const base = `https://api.data.gov/ed/collegescorecard/v1/schools?api_key=${encodeURIComponent(key)}&school.degrees_awarded.highest=4&per_page=50&page=${page}`;
      let res = await this.http.json<{ metadata: { total: number }; results: ScorecardSchool[] }>(`${base}&fields=${fields}`);
      // Older API versions reject sub-field selection on arrays; ask for the whole array instead.
      if (res.results.length && res.results.every((s) => !s['latest.programs.cip_4_digit'] && !s.latest?.programs)) {
        res = await this.http.json(`${base}&fields=id,school.name,school.city,school.state,school.school_url,latest.programs.cip_4_digit`);
      }
      total = res.metadata.total;
      for (const s of res.results) {
        this.bump(stats, 'schools');
        const row = parseScorecardSchool(s);
        if (!row || !row.programs.length) {
          this.bump(stats, 'skippedSchools');
          continue;
        }
        let uni = await this.findUniversity({ registerRef: ['SCORECARD', row.unitId], names: [row.name], countryCode: 'US', state: row.state });
        if (!uni) {
          uni = await this.prisma.university.create({
            data: {
              name: row.name,
              location: [row.city, row.state].filter(Boolean).join(', ') || 'United States',
              country: 'United States',
              countryCode: 'US',
              state: row.state,
              city: row.city,
              website: row.website,
              source: 'scorecard',
              lastSyncedAt: new Date(),
            },
          });
          this.bump(stats, 'universitiesCreated');
        }
        uni = await this.addRegister(uni, 'SCORECARD', row.unitId);
        await this.upsertPrograms(uni, row.programs.map((x) => ({ ...x, catalogLink: row.website })), 'scorecard', stats);
      }
      page++;
      if (page >= (p.limit ?? Infinity)) break;
    }
  }

  // ------------------------------------------------------------------ programmes (shared)

  private async upsertPrograms(
    uni: University,
    rows: { externalId: string; programName: string; degreeLevel: 'MS' | 'PhD'; field: string | null; cipCode?: string; catalogLink?: string | null; studyMode?: string; durationMonths?: number | null; tuitionPerYear?: number | null; totalCourseCost?: number | null; tuitionCurrency?: string }[],
    source: string,
    stats: Stats,
  ) {
    const manual = await this.prisma.program.findMany({ where: { universityId: uni.id, externalId: null }, select: { id: true, programName: true, degreeLevel: true, field: true } });
    for (const r of rows) {
      const data = {
        programName: r.programName,
        degreeLevel: r.degreeLevel,
        field: r.field,
        cipCode: r.cipCode ?? null,
        studyMode: r.studyMode ?? null,
        durationMonths: r.durationMonths ?? null,
        tuitionPerYear: r.tuitionPerYear ?? null,
        totalCourseCost: r.totalCourseCost ?? null,
        tuitionCurrency: r.tuitionPerYear != null ? r.tuitionCurrency ?? null : null,
        lastSyncedAt: new Date(),
      };
      const existing = await this.prisma.program.findUnique({ where: { externalId: r.externalId }, select: { id: true } });
      if (existing) {
        await this.prisma.program.update({ where: { id: existing.id }, data: { ...data, universityId: uni.id } });
        this.bump(stats, 'programsUpdated');
        continue;
      }
      // A seed/admin programme covering the same subject and level: enrich it instead of adding a twin.
      const fieldKey = r.field ? normInstitution(r.field) : null;
      const twin = fieldKey && manual.find((m) => m.degreeLevel === r.degreeLevel && !m.field && normInstitution(m.programName).includes(fieldKey));
      if (twin) {
        await this.prisma.program.update({ where: { id: twin.id }, data: { field: r.field, cipCode: data.cipCode, lastSyncedAt: data.lastSyncedAt } });
        twin.field = r.field;
        this.bump(stats, 'programsLinked');
        continue;
      }
      await this.prisma.program.create({ data: { ...data, universityId: uni.id, externalId: r.externalId, source, catalogLink: r.catalogLink ?? uni.website } });
      this.bump(stats, 'programsCreated');
    }
  }

  // ------------------------------------------------------------------ CRICOS (Australian programmes)

  private async cricos(p: SyncParams, stats: Stats) {
    const pkg = await this.http.json<{ result: { resources: { name: string; format: string; url: string }[] } }>('https://data.gov.au/data/api/3/action/package_show?id=cricos');
    const find = (re: RegExp) => pkg.result.resources.find((r) => re.test(r.name) && /csv/i.test(r.format))?.url;
    const instUrl = find(/^CRICOS Institutions/i);
    const courseUrl = find(/^CRICOS Courses/i);
    if (!instUrl || !courseUrl) throw new Error('CRICOS: the Institutions/Courses CSV resources were not found on data.gov.au');
    const [institutions, courses] = await Promise.all([this.http.text(instUrl), this.http.text(courseUrl)]);
    const inst = new Map(parseCricosInstitutions(institutions).map((i) => [i.providerCode, i]));
    const byProvider = new Map<string, ReturnType<typeof parseCricosCourses>>();
    for (const c of parseCricosCourses(courses)) {
      const list = byProvider.get(c.providerCode) ?? [];
      list.push(c);
      byProvider.set(c.providerCode, list);
    }
    stats.source = `${redact(courseUrl)}`;
    let n = 0;
    for (const [code, list] of byProvider) {
      const i = inst.get(code);
      if (!i) {
        this.bump(stats, 'unknownProviders');
        continue;
      }
      let uni = await this.findUniversity({ registerRef: ['CRICOS', code], names: [i.name, i.tradingName ?? ''], countryCode: 'AU' });
      if (!uni) {
        uni = await this.prisma.university.create({
          data: { name: i.name, location: i.state ?? 'Australia', country: 'Australia', countryCode: 'AU', state: i.state, website: i.website, source: 'cricos', lastSyncedAt: new Date() },
        });
        this.bump(stats, 'universitiesCreated');
      }
      uni = await this.addRegister(uni, 'CRICOS', code);
      await this.upsertPrograms(uni, list.map((c) => ({ ...c, tuitionCurrency: CURRENCY.AU })), 'cricos', stats);
      this.bump(stats, 'providers');
      if (++n >= (p.limit ?? Infinity)) break;
    }
  }

  // ------------------------------------------------------------------ registers (OfS, DLI)

  private async register(p: SyncParams, stats: Stats) {
    const code = p.register;
    if (!code || !(code in REGISTERS) || !p.text) throw new Error('register: pass register (OFS | DLI) and the file text');
    const cc = REGISTERS[code].country as CountryCode;
    const entries = parseRegister(p.text);
    if (!entries.length) throw new Error('register: no institution names found. Check the file has a name column.');
    const matched = new Set<string>();
    for (const e of entries) {
      this.bump(stats, 'entries');
      const uni = await this.findUniversity({ registerRef: e.ref ? [code, e.ref] : undefined, names: [e.name], countryCode: cc });
      if (!uni) {
        this.bump(stats, 'unmatched');
        this.note(stats, 'unmatchedNames', e.name, 100);
        continue;
      }
      matched.add(uni.id);
      await this.addRegister(uni, code, e.ref);
      this.bump(stats, 'matched');
    }
    // A full list replaces the last one: drop the flag from universities no longer on it.
    const stale = await this.prisma.university.findMany({ where: { registers: { has: code }, countryCode: cc, id: { notIn: [...matched] } }, select: { id: true, registers: true } });
    for (const s of stale) await this.prisma.university.update({ where: { id: s.id }, data: { registers: s.registers.filter((r) => r !== code) } });
    stats.removed = stale.length;
  }
}
