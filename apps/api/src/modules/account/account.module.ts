import { Body, Controller, Get, Injectable, Module, Put } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { IsObject } from 'class-validator';
import { Keys } from '../../common/cache/cache-keys';
import { CacheService } from '../../common/cache/cache.service';
import { AllowBeforeSetup, AuthUser, CurrentUser, Public } from '../../common/decorators';
import { NOTIFICATION_KINDS, NotificationKind } from '../../common/notify/notify.service';
import { PrismaService } from '../../common/prisma/prisma.service';

class PrefsDto {
  /** { APPLICATION_DEADLINE: false, ... } — kinds that can't be turned off are ignored. */
  @IsObject() email: Record<string, boolean>;
}

@Injectable()
export class AccountService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
  ) {}

  async prefs(user: AuthUser) {
    const u = await this.prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { notificationPrefs: true } });
    const email = ((u.notificationPrefs ?? {}) as { email?: Record<string, boolean> }).email ?? {};
    return {
      kinds: Object.entries(NOTIFICATION_KINDS).map(([kind, k]) => ({ kind, ...k, email: k.optional ? email[kind] !== false : true })),
    };
  }

  async setPrefs(user: AuthUser, dto: PrefsDto) {
    const email: Partial<Record<NotificationKind, boolean>> = {};
    for (const [k, v] of Object.entries(dto.email ?? {})) {
      const kind = k as NotificationKind;
      if (NOTIFICATION_KINDS[kind]?.optional && typeof v === 'boolean') email[kind] = v;
    }
    await this.prisma.user.update({ where: { id: user.id }, data: { notificationPrefs: { email } as Prisma.InputJsonValue } });
    return this.prefs(user);
  }

  /** Where the student is on the journey: discovery → outreach & documents → applications & funding. */
  async journey(user: AuthUser) {
    const studentId = user.studentProfileId;
    if (!studentId) return { steps: [] };
    const [saved, outreach, docs, drafts, lors, apps, submitted, scholarships] = await Promise.all([
      this.prisma.savedItem.count({ where: { studentId } }),
      this.prisma.professorOutreach.count({ where: { studentId, emailSentTime: { not: null } } }),
      this.prisma.studentDocument.count({ where: { studentId } }),
      this.prisma.writingDraft.count({ where: { studentId, kind: 'SOP' } }),
      this.prisma.recommendationRequest.count({ where: { studentId, status: { not: 'CANCELLED' } } }),
      this.prisma.application.count({ where: { studentId } }),
      this.prisma.application.count({ where: { studentId, status: { in: ['SUBMITTED', 'UNDER_REVIEW', 'INTERVIEW', 'ACCEPTED', 'REJECTED', 'VISA'] } } }),
      this.prisma.scholarshipTrack.count({ where: { studentId } }),
    ]);
    const steps = [
      { key: 'shortlist', stage: 'Discover', title: 'Shortlist universities and programmes', done: saved + apps > 0, href: '/programs', count: saved },
      { key: 'scholarships', stage: 'Discover', title: 'Follow scholarships you qualify for', done: scholarships > 0, href: '/scholarships', count: scholarships },
      { key: 'outreach', stage: 'Reach out', title: 'Email professors whose work fits yours', done: outreach > 0, href: '/professors', count: outreach },
      { key: 'sop', stage: 'Prepare', title: 'Draft your statement of purpose', done: drafts > 0, href: '/writing', count: drafts },
      { key: 'documents', stage: 'Prepare', title: 'Upload transcripts and test reports', done: docs > 0, href: '/documents', count: docs },
      { key: 'lor', stage: 'Prepare', title: 'Ask referees for recommendations', done: lors > 0, href: '/recommendations', count: lors },
      { key: 'apply', stage: 'Apply', title: 'Submit your applications', done: submitted > 0, href: '/applications', count: submitted },
    ];
    return { steps, done: steps.filter((x) => x.done).length };
  }

  /** Numbers for the public landing page. Cached for an hour. */
  stats() {
    return this.cache.wrap(Keys.univ('public-stats'), 3600, async () => {
      const [universities, programs, professors, scholarships, countries] = await Promise.all([
        this.prisma.university.count(),
        this.prisma.program.count(),
        this.prisma.professor.count(),
        this.prisma.scholarship.count({ where: { isActive: true } }),
        this.prisma.university.groupBy({ by: ['country'], _count: { _all: true } }),
      ]);
      return {
        universities,
        programs,
        professors,
        scholarships,
        byCountry: Object.fromEntries(countries.map((c) => [c.country, c._count._all])),
      };
    });
  }
}

@Controller()
export class AccountController {
  constructor(private readonly svc: AccountService) {}

  @AllowBeforeSetup() @Get('me/notifications') prefs(@CurrentUser() u: AuthUser) {
    return this.svc.prefs(u);
  }
  @AllowBeforeSetup() @Put('me/notifications') setPrefs(@CurrentUser() u: AuthUser, @Body() dto: PrefsDto) {
    return this.svc.setPrefs(u, dto);
  }
  @Get('me/journey') journey(@CurrentUser() u: AuthUser) {
    return this.svc.journey(u);
  }
  @Public() @Get('public/stats') stats() {
    return this.svc.stats();
  }
}

@Module({ controllers: [AccountController], providers: [AccountService] })
export class AccountModule {}
