import { Body, Controller, Delete, Get, Injectable, Logger, Module, NotFoundException, OnModuleInit, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { PartialType } from '@nestjs/mapped-types';
import { Prisma } from '@prisma/client';
import { ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsIn, IsOptional, IsString, IsUrl, Matches, MaxLength, MinLength } from 'class-validator';
import { AuditService } from '../../common/audit/audit.service';
import { AuthUser, CurrentUser, Roles } from '../../common/decorators';
import { PrismaService } from '../../common/prisma/prisma.service';
import { requireStudent } from '../../common/student';
import { CURATED_SCHOLARSHIPS } from './curated';

const COUNTRIES = ['United States', 'United Kingdom', 'Canada', 'Australia'];
export const TRACK_STATUSES = ['INTERESTED', 'APPLYING', 'SUBMITTED', 'AWARDED', 'NOT_AWARDED'] as const;

export class ScholarshipDto {
  @IsString() @Matches(/^[a-z0-9-]{2,60}$/) slug: string;
  @IsString() @MinLength(3) @MaxLength(160) name: string;
  @IsString() @MinLength(2) @MaxLength(160) provider: string;
  @IsArray() @ArrayMaxSize(4) @IsIn(COUNTRIES, { each: true }) countries: string[];
  @IsArray() @IsIn(['MS', 'PhD'], { each: true }) degreeLevels: string[];
  @IsIn(['FULL', 'PARTIAL', 'TUITION']) fundingType: string;
  @IsString() @MaxLength(400) coverage: string;
  @IsString() @MaxLength(400) eligibility: string;
  @IsOptional() @IsBoolean() forBangladesh?: boolean;
  @IsOptional() @IsString() @MaxLength(40) cycle?: string;
  @IsOptional() @IsDateString() opensOn?: string;
  @IsOptional() @IsDateString() deadline?: string;
  @IsOptional() @IsString() @MaxLength(300) deadlineNote?: string;
  @IsUrl({ require_protocol: true }) link: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
  /** Set when staff have just checked the official page. */
  @IsOptional() @IsBoolean() markVerified?: boolean;
}
export class UpdateScholarshipDto extends PartialType(ScholarshipDto) {}

export class TrackDto {
  @IsIn([...TRACK_STATUSES]) status: string;
  @IsOptional() @IsString() @MaxLength(1000) notes?: string;
}

class ListDto {
  @IsOptional() @IsIn(COUNTRIES) country?: string;
  @IsOptional() @IsIn(['MS', 'PhD']) degreeLevel?: string;
  @IsOptional() @IsIn(['open', 'all', 'tracked']) show?: string;
}

@Injectable()
export class ScholarshipsService implements OnModuleInit {
  private readonly log = new Logger(ScholarshipsService.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Adds curated rows that don't exist yet. Never overwrites staff edits. */
  async onModuleInit() {
    try {
      const existing = new Set((await this.prisma.scholarship.findMany({ select: { slug: true } })).map((s) => s.slug));
      const missing = CURATED_SCHOLARSHIPS.filter((c) => !existing.has(c.slug));
      for (const c of missing) {
        const { verified, deadline, ...rest } = c;
        await this.prisma.scholarship.create({ data: { ...rest, deadline: deadline ? new Date(deadline) : null, verifiedAt: verified ? new Date('2026-12-06') : null } });
      }
      if (missing.length) this.log.log(`added ${missing.length} curated scholarships`);
    } catch (e) {
      // Table missing (migration not applied yet): the API still starts.
      this.log.warn(`curated scholarships not loaded: ${(e as Error).message.split('\n')[0]}`);
    }
  }

  async list(user: AuthUser, q: ListDto) {
    const studentId = user.studentProfileId;
    const now = new Date();
    const where: Prisma.ScholarshipWhereInput = {
      isActive: true,
      ...(q.country && { countries: { has: q.country } }),
      ...(q.degreeLevel && { degreeLevels: { has: q.degreeLevel } }),
      ...(q.show === 'open' && { OR: [{ deadline: null }, { deadline: { gte: now } }] }),
      ...(q.show === 'tracked' && studentId && { tracks: { some: { studentId } } }),
    };
    const rows = await this.prisma.scholarship.findMany({
      where,
      orderBy: [{ deadline: { sort: 'asc', nulls: 'last' } }, { name: 'asc' }],
      include: studentId ? { tracks: { where: { studentId }, select: { status: true, notes: true, updatedAt: true } } } : undefined,
    });
    return rows.map(({ tracks, ...s }: (typeof rows)[number] & { tracks?: { status: string; notes: string | null; updatedAt: Date }[] }) => ({
      ...s,
      state: !s.deadline ? 'ROLLING' : s.deadline < now ? 'CLOSED' : s.opensOn && s.opensOn > now ? 'UPCOMING' : 'OPEN',
      myTrack: tracks?.[0] ?? null,
    }));
  }

  async track(user: AuthUser, id: string, dto: TrackDto) {
    const studentId = requireStudent(user);
    await this.prisma.scholarship.findUniqueOrThrow({ where: { id }, select: { id: true } }).catch(() => {
      throw new NotFoundException('Scholarship not found');
    });
    return this.prisma.scholarshipTrack.upsert({
      where: { studentId_scholarshipId: { studentId, scholarshipId: id } },
      create: { studentId, scholarshipId: id, status: dto.status, notes: dto.notes },
      update: { status: dto.status, notes: dto.notes },
    });
  }

  async untrack(user: AuthUser, id: string) {
    const studentId = requireStudent(user);
    await this.prisma.scholarshipTrack.deleteMany({ where: { studentId, scholarshipId: id } });
    return { ok: true };
  }

  private toData(dto: Partial<ScholarshipDto>) {
    const { markVerified, deadline, opensOn, ...rest } = dto;
    return {
      ...rest,
      ...(deadline !== undefined && { deadline: deadline ? new Date(deadline) : null }),
      ...(opensOn !== undefined && { opensOn: opensOn ? new Date(opensOn) : null }),
      ...(markVerified && { verifiedAt: new Date() }),
    };
  }

  async create(dto: ScholarshipDto, admin: AuthUser) {
    const s = await this.prisma.scholarship.create({ data: { ...this.toData(dto), source: 'manual' } as Prisma.ScholarshipCreateInput });
    await this.audit.log(admin.id, 'SCHOLARSHIP_UPSERTED', 'SCHOLARSHIP', s.id, null, dto);
    return s;
  }

  async update(id: string, dto: UpdateScholarshipDto, admin: AuthUser) {
    const before = await this.prisma.scholarship.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('Scholarship not found');
    const s = await this.prisma.scholarship.update({ where: { id }, data: this.toData(dto) });
    await this.audit.log(admin.id, 'SCHOLARSHIP_UPSERTED', 'SCHOLARSHIP', id, before, dto);
    return s;
  }

  async remove(id: string, admin: AuthUser) {
    // Soft delete: students' tracked rows keep their history.
    await this.prisma.scholarship.update({ where: { id }, data: { isActive: false } });
    await this.audit.log(admin.id, 'SCHOLARSHIP_DELETED', 'SCHOLARSHIP', id);
    return { ok: true };
  }

  adminList() {
    return this.prisma.scholarship.findMany({ orderBy: [{ isActive: 'desc' }, { deadline: { sort: 'asc', nulls: 'last' } }], include: { _count: { select: { tracks: true } } } });
  }
}

@Controller('scholarships')
export class ScholarshipsController {
  constructor(private readonly svc: ScholarshipsService) {}

  @Get() list(@CurrentUser() u: AuthUser, @Query() q: ListDto) {
    return this.svc.list(u, q);
  }
  @Roles('ADMIN', 'SUPER_ADMIN') @Get('admin') adminList() {
    return this.svc.adminList();
  }
  @Put(':id/track') track(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() dto: TrackDto) {
    return this.svc.track(u, id, dto);
  }
  @Delete(':id/track') untrack(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.svc.untrack(u, id);
  }
  @Roles('ADMIN', 'SUPER_ADMIN') @Post() create(@Body() dto: ScholarshipDto, @CurrentUser() u: AuthUser) {
    return this.svc.create(dto, u);
  }
  @Roles('ADMIN', 'SUPER_ADMIN') @Patch(':id') update(@Param('id') id: string, @Body() dto: UpdateScholarshipDto, @CurrentUser() u: AuthUser) {
    return this.svc.update(id, dto, u);
  }
  @Roles('ADMIN', 'SUPER_ADMIN') @Delete(':id') remove(@Param('id') id: string, @CurrentUser() u: AuthUser) {
    return this.svc.remove(id, u);
  }
}

@Module({ controllers: [ScholarshipsController], providers: [ScholarshipsService] })
export class ScholarshipsModule {}
