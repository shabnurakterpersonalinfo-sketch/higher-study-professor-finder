import { Body, Controller, Delete, Get, HttpCode, Injectable, Module, NotFoundException, Param, Patch, Post, Query } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { OmitType, PartialType } from '@nestjs/mapped-types';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUrl, Max, MaxLength, Min, MinLength } from 'class-validator';
import { hashQuery, Keys, TTL } from '../../common/cache/cache-keys';
import { fxRates, toBdt } from '../../common/fx';
import { paginate } from '../../common/student';
import { AuditService } from '../../common/audit/audit.service';
import { CacheService } from '../../common/cache/cache.service';
import { AuthUser, CurrentUser, Roles } from '../../common/decorators';
import { deriveProgram } from '../../common/derive';
import { PrismaService } from '../../common/prisma/prisma.service';
import { IsId } from '../../common/validators';

/**
 * Programs carry most of the application-relevant facts in the dataset
 * (fees, waivers, GRE/IELTS, funding, WES). Admins edit the text exactly as
 * published; the structured columns are re-derived on every write.
 */
export class CreateProgramDto {
  @IsId() universityId: string;
  @IsString() @MinLength(2) @MaxLength(200) programName: string;
  @IsIn(['MS', 'PhD', 'PostDoc']) degreeLevel: string;
  @IsOptional() @IsUrl({ require_protocol: true }) catalogLink?: string;
  @IsOptional() @IsString() @MaxLength(60) deadlineDate?: string;
  @IsOptional() @IsString() @MaxLength(40) applicationFee?: string;
  @IsOptional() @IsString() @MaxLength(60) feeWaiverType?: string;
  @IsOptional() @IsString() @MaxLength(500) feeWaiverInfo?: string;
  @IsOptional() @IsString() @MaxLength(200) greRequirement?: string;
  @IsOptional() @IsString() @MaxLength(200) ieltsRequirement?: string;
  @IsOptional() @IsString() @MaxLength(1000) financialAidPolicy?: string;
  @IsOptional() @IsString() @MaxLength(1000) limitationsNotes?: string;
}
export class ProgramSearchDto {
  @IsOptional() @IsString() @MaxLength(100) q?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(4) @IsIn(['United States', 'United Kingdom', 'Canada', 'Australia'], { each: true }) countries?: string[];
  @IsOptional() @IsIn(['MS', 'PhD', 'PostDoc']) degreeLevel?: string;
  @IsOptional() @IsString() @MaxLength(100) field?: string;
  @IsOptional() @IsId() universityId?: string;
  /** Yearly tuition ceiling in BDT (converted with approximate rates). */
  @IsOptional() @IsInt() @Min(0) maxTuitionBdt?: number;
  @IsOptional() @IsIn(['GUARANTEED', 'AVAILABLE', 'CONDITIONAL']) fundingLevel?: string;
  @IsOptional() @IsBoolean() hasTuition?: boolean;
  @IsOptional() @IsBoolean() verifiedOnly?: boolean;
  @IsOptional() @IsIn(['relevance', 'tuition', 'name', 'university']) sort?: string;
  @IsOptional() @IsInt() @Min(1) page?: number;
  @IsOptional() @IsInt() @Min(1) @Max(100) pageSize?: number;
}

export class UpdateProgramDto extends PartialType(OmitType(CreateProgramDto, ['universityId'] as const)) {}

@Injectable()
export class ProgramsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Programme explorer. Tuition is compared in BDT using approximate rates so
   * one budget filter works across USD, GBP, CAD and AUD.
   */
  async search(dto: ProgramSearchDto) {
    const { skip, take, page, pageSize } = paginate(dto.page, dto.pageSize ?? 20);
    return this.cache.wrap(Keys.univ(`programs:${hashQuery(dto)}`), TTL.DIRECTORY, async () => {
      const rates = fxRates();
      const where: Prisma.Sql[] = [Prisma.sql`TRUE`];
      const q = dto.q?.trim();
      if (q) where.push(Prisma.sql`(g."programName" ILIKE ${'%' + q + '%'} OR g."field" ILIKE ${'%' + q + '%'} OR u."name" ILIKE ${'%' + q + '%'})`);
      if (dto.countries?.length) where.push(Prisma.sql`u."country" = ANY(${dto.countries}::text[])`);
      if (dto.degreeLevel) where.push(Prisma.sql`g."degreeLevel" = ${dto.degreeLevel}`);
      if (dto.field) where.push(Prisma.sql`(g."field" ILIKE ${'%' + dto.field + '%'} OR g."programName" ILIKE ${'%' + dto.field + '%'})`);
      if (dto.universityId) where.push(Prisma.sql`g."universityId" = ${dto.universityId}`);
      if (dto.fundingLevel) where.push(Prisma.sql`g."fundingLevel" = ${dto.fundingLevel}`);
      if (dto.verifiedOnly) where.push(Prisma.sql`cardinality(u."registers") > 0`);
      // Tuition in BDT = amount × rate for its currency (rates passed as a JSON object).
      const bdt = Prisma.sql`(g."tuitionPerYear" * (${JSON.stringify(rates)}::jsonb ->> g."tuitionCurrency")::float)`;
      if (dto.hasTuition) where.push(Prisma.sql`g."tuitionPerYear" IS NOT NULL`);
      if (dto.maxTuitionBdt != null) where.push(Prisma.sql`${bdt} <= ${dto.maxTuitionBdt}`);
      const w = Prisma.join(where, ' AND ');
      const order =
        dto.sort === 'tuition'
          ? Prisma.sql`${bdt} ASC NULLS LAST, g."programName"`
          : dto.sort === 'name'
            ? Prisma.sql`g."programName", u."name"`
            : dto.sort === 'university'
              ? Prisma.sql`u."name", g."programName"`
              : q
                ? Prisma.sql`GREATEST(similarity(g."programName", ${q}), similarity(coalesce(g."field", ''), ${q})) DESC, u."csRankPosition" ASC NULLS LAST`
                : Prisma.sql`u."csRankPosition" ASC NULLS LAST, u."worksCount" DESC NULLS LAST, g."programName"`;
      const [items, count] = await Promise.all([
        this.prisma.$queryRaw<Record<string, unknown>[]>`
          SELECT g."id", g."programName", g."degreeLevel", g."field", g."studyMode", g."durationMonths", g."tuitionPerYear", g."tuitionCurrency",
                 g."deadlineDate", g."applicationFee", g."fundingLevel", g."greRequired", g."ieltsMinOverall", g."catalogLink", g."source", g."lastSyncedAt",
                 u."id" AS "universityId", u."name" AS "universityName", u."location" AS "universityLocation", u."country" AS "universityCountry",
                 u."registers" AS "universityRegisters", u."csRank" AS "universityCsRank"
          FROM "Program" g JOIN "University" u ON u."id" = g."universityId"
          WHERE ${w} ORDER BY ${order} OFFSET ${skip} LIMIT ${take}`,
        this.prisma.$queryRaw<{ n: bigint }[]>`SELECT count(*) n FROM "Program" g JOIN "University" u ON u."id" = g."universityId" WHERE ${w}`,
      ]);
      return {
        items: items.map((r) => ({ ...r, tuitionPerYearBdt: toBdt(r.tuitionPerYear as number | null, r.tuitionCurrency as string | null) })),
        total: Number(count[0]?.n ?? 0),
        page,
        pageSize,
      };
    });
  }

  /** Filter options for the explorer. */
  facets() {
    return this.cache.wrap(Keys.univ('programs:facets'), TTL.DIRECTORY, async () => {
      const [fields, countries, levels] = await Promise.all([
        this.prisma.$queryRaw<{ k: string; n: bigint }[]>`SELECT "field" k, count(*) n FROM "Program" WHERE "field" IS NOT NULL GROUP BY 1 ORDER BY 2 DESC LIMIT 60`,
        this.prisma.$queryRaw<{ k: string; n: bigint }[]>`SELECT u."country" k, count(*) n FROM "Program" g JOIN "University" u ON u."id" = g."universityId" GROUP BY 1 ORDER BY 2 DESC`,
        this.prisma.$queryRaw<{ k: string; n: bigint }[]>`SELECT "degreeLevel" k, count(*) n FROM "Program" GROUP BY 1 ORDER BY 2 DESC`,
      ]);
      const f = (rows: { k: string; n: bigint }[]) => rows.map((r) => ({ key: r.k, count: Number(r.n) }));
      return { fields: f(fields), countries: f(countries), degreeLevels: f(levels) };
    });
  }

  list(universityId?: string) {
    return this.prisma.program.findMany({
      where: universityId ? { universityId } : {},
      take: universityId ? undefined : 500,
      orderBy: [{ university: { csRankPosition: { sort: 'asc', nulls: 'last' } } }, { programName: 'asc' }],
      include: { university: { select: { id: true, name: true, wesRequired: true } } },
    });
  }

  async get(id: string) {
    const p = await this.prisma.program.findUnique({ where: { id }, include: { university: { select: { id: true, name: true, location: true, wesRequired: true } } } });
    if (!p) throw new NotFoundException('Program not found');
    return p;
  }

  async create(dto: CreateProgramDto, admin: AuthUser) {
    const p = await this.prisma.program.create({ data: { ...dto, ...deriveProgram(dto) } });
    await this.audit.log(admin.id, 'PROGRAM_UPSERTED', 'PROGRAM', p.id, null, dto);
    await this.cache.invalidateUniversities();
    return p;
  }

  async update(id: string, dto: UpdateProgramDto, admin: AuthUser) {
    const before = await this.get(id);
    const merged = { ...before, ...dto };
    const p = await this.prisma.program.update({ where: { id }, data: { ...dto, ...deriveProgram(merged) } });
    await this.audit.log(admin.id, 'PROGRAM_UPSERTED', 'PROGRAM', id, before, dto);
    await this.cache.invalidateUniversities();
    return p;
  }

  async remove(id: string, admin: AuthUser) {
    const apps = await this.prisma.application.count({ where: { programId: id } });
    const before = await this.prisma.program.delete({ where: { id } });
    await this.audit.log(admin.id, 'PROGRAM_DELETED', 'PROGRAM', id, before, { deletedApplications: apps });
    await this.cache.invalidateUniversities();
    return { ok: true, deletedApplications: apps };
  }
}

@Controller('programs')
export class ProgramsController {
  constructor(private readonly svc: ProgramsService) {}

  @HttpCode(200) @Post('search') search(@Body() dto: ProgramSearchDto) {
    return this.svc.search(dto);
  }
  @Get('facets') facets() {
    return this.svc.facets();
  }
  @Get() list(@Query('universityId') universityId?: string) {
    return this.svc.list(universityId);
  }
  @Get(':id') get(@Param('id') id: string) {
    return this.svc.get(id);
  }
  @Roles('ADMIN', 'SUPER_ADMIN') @Post() create(@Body() dto: CreateProgramDto, @CurrentUser() u: AuthUser) {
    return this.svc.create(dto, u);
  }
  @Roles('ADMIN', 'SUPER_ADMIN') @Patch(':id') update(@Param('id') id: string, @Body() dto: UpdateProgramDto, @CurrentUser() u: AuthUser) {
    return this.svc.update(id, dto, u);
  }
  @Roles('ADMIN', 'SUPER_ADMIN') @Delete(':id') remove(@Param('id') id: string, @CurrentUser() u: AuthUser) {
    return this.svc.remove(id, u);
  }
}

@Module({ controllers: [ProgramsController], providers: [ProgramsService] })
export class ProgramsModule {}
