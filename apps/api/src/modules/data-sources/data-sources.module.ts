/**
 * Admin → Data sources: run the real-directory importers, see what each run
 * did, and merge duplicate universities.
 */
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Injectable,
  Logger,
  Module,
  NotFoundException,
  Param,
  ParseFilePipeBuilder,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Prisma } from '@prisma/client';
import { ArrayMaxSize, IsArray, IsIn, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import { AuditService } from '../../common/audit/audit.service';
import { CacheService } from '../../common/cache/cache.service';
import { AuthUser, CurrentUser, Roles } from '../../common/decorators';
import { PrismaService } from '../../common/prisma/prisma.service';
import { IsId } from '../../common/validators';
import { DirectorySyncService, REGISTERS, SYNC_SOURCES, SyncParams, SyncSource } from '../../sync/directory-sync.service';
import { TARGET_COUNTRIES } from '../../sync/match';
import { dataSyncQueue } from '../../sync/queue';

const SOURCE_INFO: Record<SyncSource, { title: string; body: string; license: string; url: string; needs?: string }> = {
  'openalex-institutions': {
    title: 'Universities (OpenAlex + ROR)',
    body: 'Research-active universities in the US, UK, Canada and Australia, with ROR ids, websites and research output.',
    license: 'CC0',
    url: 'https://openalex.org',
    needs: 'OPENALEX_API_KEY recommended',
  },
  'openalex-authors': {
    title: 'Researchers (OpenAlex)',
    body: 'Active researchers at imported universities with h-index, citations, recent works, topics and ORCID. Run after universities.',
    license: 'CC0',
    url: 'https://openalex.org',
    needs: 'OPENALEX_API_KEY recommended',
  },
  scorecard: {
    title: "US master's and doctoral programmes (College Scorecard)",
    body: 'Every graduate programme reported to the US Department of Education, by field (CIP) and level. Marks universities as on the Scorecard register.',
    license: 'Public domain',
    url: 'https://collegescorecard.ed.gov/data/',
    needs: 'SCORECARD_API_KEY (free from api.data.gov)',
  },
  cricos: {
    title: 'Australian postgraduate courses (CRICOS)',
    body: "Master's and doctoral courses open to international students, with duration and tuition in AUD. Attribution required (CC BY).",
    license: 'Creative Commons Attribution (CC BY)',
    url: 'https://data.gov.au/data/dataset/cricos',
  },
  register: {
    title: 'Official registers (OfS, IRCC DLI)',
    body: 'Upload the Office for Students register (England) or the Designated Learning Institutions list (Canada) to mark verified universities.',
    license: 'Open Government Licence / Crown copyright',
    url: 'https://www.officeforstudents.org.uk/for-providers/regulatory-resources/the-ofs-register/',
  },
};

export class RunSyncDto {
  @IsOptional() @IsArray() @ArrayMaxSize(4) @IsIn([...TARGET_COUNTRIES], { each: true }) countries?: ('US' | 'GB' | 'CA' | 'AU')[];
  @IsOptional() @IsInt() @Min(0) @Max(1_000_000) minWorks?: number;
  @IsOptional() @IsArray() @ArrayMaxSize(500) @IsId({ each: true }) universityIds?: string[];
  @IsOptional() @IsInt() @Min(1) @Max(2000) maxPerInstitution?: number;
  @IsOptional() @IsInt() @Min(0) @Max(200) minHIndex?: number;
  @IsOptional() @IsInt() @Min(1) @Max(100_000) limit?: number;
}

export class RegisterUploadDto {
  @IsIn(['OFS', 'DLI']) register: 'OFS' | 'DLI';
}

export class MergeDto {
  @IsId() intoId: string;
}

@Injectable()
export class DataSourcesService {
  private readonly log = new Logger(DataSourcesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
    private readonly audit: AuditService,
    private readonly sync: DirectorySyncService,
  ) {}

  async overview() {
    const [runs, uniBySource, progBySource, profBySource, registers] = await Promise.all([
      this.prisma.$queryRaw<{ source: string; id: string; status: string; startedAt: Date; finishedAt: Date | null; stats: unknown; error: string | null }[]>`
        SELECT DISTINCT ON ("source") "source", "id", "status", "startedAt", "finishedAt", "stats", "error"
        FROM "DataSyncRun" ORDER BY "source", "startedAt" DESC`,
      this.prisma.university.groupBy({ by: ['source'], _count: { _all: true } }),
      this.prisma.program.groupBy({ by: ['source'], _count: { _all: true } }),
      this.prisma.professor.groupBy({ by: ['source'], _count: { _all: true } }),
      this.prisma.$queryRaw<{ code: string; n: bigint }[]>`SELECT r AS code, count(*) AS n FROM "University", unnest("registers") r GROUP BY 1`,
    ]);
    const last = new Map(runs.map((r) => [r.source, r]));
    const counts = (rows: { source: string; _count: { _all: number } }[]) => Object.fromEntries(rows.map((r) => [r.source, r._count._all]));
    return {
      sources: SYNC_SOURCES.map((s) => ({ id: s, ...SOURCE_INFO[s], lastRun: last.get(s) ?? null })),
      registers: Object.entries(REGISTERS).map(([code, r]) => ({ code, ...r, universities: Number(registers.find((x) => x.code === code)?.n ?? 0) })),
      totals: { universities: counts(uniBySource), programs: counts(progBySource), professors: counts(profBySource) },
      config: {
        openalexKey: !!process.env.OPENALEX_API_KEY,
        scorecardKey: !!process.env.SCORECARD_API_KEY,
        scheduled: process.env.DATA_SYNC_SCHEDULE !== 'off',
      },
    };
  }

  runs(source?: string) {
    return this.prisma.dataSyncRun.findMany({
      where: source ? { source } : {},
      orderBy: { startedAt: 'desc' },
      take: 30,
      include: { triggeredBy: { select: { email: true } } },
    });
  }

  async start(source: string, params: SyncParams, admin: AuthUser) {
    if (!(SYNC_SOURCES as readonly string[]).includes(source)) throw new NotFoundException(`Unknown data source "${source}"`);
    const running = await this.prisma.dataSyncRun.findFirst({ where: { source, status: { in: ['QUEUED', 'RUNNING'] }, startedAt: { gt: new Date(Date.now() - 6 * 3_600_000) } } });
    if (running) throw new BadRequestException('This source is already running. Wait for it to finish.');
    const safe = { ...params, text: params.text ? `${params.text.length} characters` : undefined };
    const run = await this.prisma.dataSyncRun.create({ data: { source, status: 'QUEUED', params: safe as Prisma.InputJsonValue, triggeredById: admin.id } });
    await this.audit.log(admin.id, 'DATA_SYNC_STARTED', 'DATA_SOURCE', run.id, null, { source, ...safe });
    if (process.env.DATA_SYNC_INLINE === '1') {
      // Single-process deployments and tests: run here, in the background.
      void this.sync.run(source as SyncSource, params, admin.id, run.id).catch((e) => this.log.error(e.message));
    } else {
      await dataSyncQueue().add('run', { runId: run.id, source, params: params as Record<string, unknown>, triggeredById: admin.id }, { removeOnComplete: 100, removeOnFail: 200, attempts: 1 });
    }
    return run;
  }

  /** Likely duplicates: same normalised name, or near-identical names in the same place. */
  async duplicates() {
    const rows = await this.prisma.$queryRaw<{ a_id: string; a_name: string; a_location: string; a_source: string; a_professors: bigint; a_programs: bigint; b_id: string; b_name: string; b_location: string; b_source: string; b_professors: bigint; b_programs: bigint; reason: string }[]>`
      WITH u AS (
        SELECT u.*, hs_norm_institution(u."name") AS k,
               (SELECT count(*) FROM "Professor" p WHERE p."universityId" = u."id") AS professors,
               (SELECT count(*) FROM "Program" g WHERE g."universityId" = u."id") AS programs
        FROM "University" u
      )
      SELECT a."id" a_id, a."name" a_name, a."location" a_location, a."source" a_source, a.professors a_professors, a.programs a_programs,
             b."id" b_id, b."name" b_name, b."location" b_location, b."source" b_source, b.professors b_professors, b.programs b_programs,
             CASE WHEN a.k = b.k THEN 'Same name'
                  WHEN a."location" = b."location" THEN 'Similar name, same location'
                  ELSE 'Similar name' END AS reason
      FROM u a JOIN u b ON a."id" < b."id"
        AND a."country" = b."country"
        AND (a.k = b.k
             OR similarity(a."name", b."name") > 0.75
             OR (a."location" = b."location" AND (b.k LIKE a.k || '%' OR a.k LIKE b.k || '%')))
      ORDER BY (a.k = b.k) DESC, a."name"
      LIMIT 100`;
    const side = (r: (typeof rows)[number], p: 'a' | 'b') => ({
      id: r[`${p}_id`],
      name: r[`${p}_name`],
      location: r[`${p}_location`],
      source: r[`${p}_source`],
      professors: Number(r[`${p}_professors`]),
      programs: Number(r[`${p}_programs`]),
    });
    return rows.map((r) => ({ reason: r.reason, a: side(r, 'a'), b: side(r, 'b') }));
  }

  /**
   * Moves programmes, professors, saved bookmarks and external ids from `id`
   * into `intoId`, fills the target's empty fields, then deletes `id`.
   */
  async merge(id: string, intoId: string, admin: AuthUser) {
    if (id === intoId) throw new BadRequestException('Pick two different universities.');
    const [from, into] = await Promise.all([this.prisma.university.findUnique({ where: { id } }), this.prisma.university.findUnique({ where: { id: intoId } })]);
    if (!from || !into) throw new NotFoundException('University not found');
    const result = await this.prisma.$transaction(async (tx) => {
      const programs = await tx.program.updateMany({ where: { universityId: id }, data: { universityId: intoId } });
      const professors = await tx.professor.updateMany({ where: { universityId: id }, data: { universityId: intoId } });
      // Bookmarks: drop the ones that would collide, move the rest.
      await tx.$executeRaw`DELETE FROM "SavedItem" s WHERE s."type" = 'UNIVERSITY' AND s."targetId" = ${id}
        AND EXISTS (SELECT 1 FROM "SavedItem" t WHERE t."studentId" = s."studentId" AND t."type" = 'UNIVERSITY' AND t."targetId" = ${intoId})`;
      const saved = await tx.savedItem.updateMany({ where: { type: 'UNIVERSITY', targetId: id }, data: { targetId: intoId } });
      // Free the unique ids before giving them to the target.
      await tx.university.update({ where: { id }, data: { rorId: null, openalexId: null } });
      const refs = { ...((from.registerRefs as object) ?? {}), ...((into.registerRefs as object) ?? {}) };
      await tx.university.update({
        where: { id: intoId },
        data: {
          rorId: into.rorId ?? from.rorId,
          openalexId: into.openalexId ?? from.openalexId,
          csRank: into.csRank ?? from.csRank,
          csRankPosition: into.csRankPosition ?? from.csRankPosition,
          csRankTied: into.csRank ? into.csRankTied : from.csRankTied,
          wesRequired: into.wesRequired || from.wesRequired,
          website: into.website ?? from.website,
          city: into.city ?? from.city,
          countryCode: into.countryCode ?? from.countryCode,
          worksCount: into.worksCount ?? from.worksCount,
          citedByCount: into.citedByCount ?? from.citedByCount,
          hIndex: into.hIndex ?? from.hIndex,
          registers: [...new Set([...into.registers, ...from.registers])],
          registerRefs: refs,
        },
      });
      await tx.university.delete({ where: { id } });
      await this.audit.log(admin.id, 'UNIVERSITY_MERGED', 'UNIVERSITY', intoId, { merged: from }, { programs: programs.count, professors: professors.count, saved: saved.count }, tx);
      return { programs: programs.count, professors: professors.count, saved: saved.count };
    });
    await Promise.all([this.cache.invalidateUniversities(), this.cache.invalidateProfessors()]);
    return { ok: true, into: { id: into.id, name: into.name }, moved: result };
  }
}

@Roles('ADMIN', 'SUPER_ADMIN')
@Controller('admin/data-sources')
export class DataSourcesController {
  constructor(private readonly svc: DataSourcesService) {}

  @Get() overview() {
    return this.svc.overview();
  }
  @Get('runs') runs(@Query('source') source?: string) {
    return this.svc.runs(source);
  }
  @Get('duplicates') duplicates() {
    return this.svc.duplicates();
  }
  @HttpCode(200) @Post('merge/:id') merge(@Param('id') id: string, @Body() dto: MergeDto, @CurrentUser() u: AuthUser) {
    return this.svc.merge(id, dto.intoId, u);
  }
  @HttpCode(202)
  @Post('register')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 8 * 1024 * 1024, files: 1 } }))
  register(
    @Body() dto: RegisterUploadDto,
    @UploadedFile(new ParseFilePipeBuilder().addMaxSizeValidator({ maxSize: 8 * 1024 * 1024 }).build({ fileIsRequired: true })) file: Express.Multer.File,
    @CurrentUser() u: AuthUser,
  ) {
    const text = file.buffer.toString('utf8');
    if (text.includes('�')) throw new BadRequestException('The file is not UTF-8 text. Save it as "CSV UTF-8" or upload the saved web page (.html).');
    return this.svc.start('register', { register: dto.register, text }, u);
  }
  @HttpCode(202) @Post(':source/run') run(@Param('source') source: string, @Body() dto: RunSyncDto, @CurrentUser() u: AuthUser) {
    if (source === 'register') throw new BadRequestException('Upload the register file instead.');
    return this.svc.start(source, dto, u);
  }
}

@Module({ controllers: [DataSourcesController], providers: [DataSourcesService, DirectorySyncService] })
export class DataSourcesModule {}
