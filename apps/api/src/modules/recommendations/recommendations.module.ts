/**
 * Recommendation-letter requests. The student lists the applications a
 * referee should write for; the referee gets a private link (no account) that
 * shows where to submit and lets them confirm each one or decline.
 * Letters go to universities directly; HigherStudy never sees them.
 */
import { BadRequestException, Body, Controller, ForbiddenException, Get, GoneException, HttpCode, Injectable, Module, NotFoundException, Param, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ArrayMaxSize, IsArray, IsDateString, IsEmail, IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { createHash, randomBytes } from 'crypto';
import { AuthUser, CurrentUser, Public } from '../../common/decorators';
import { MailService } from '../../common/mail/mail.service';
import { NotifyService } from '../../common/notify/notify.service';
import { PLANS } from '../../common/plans';
import { PrismaService } from '../../common/prisma/prisma.service';
import { requireStudent } from '../../common/student';
import { IsId } from '../../common/validators';

const DAY = 86_400_000;
const hash = (t: string) => createHash('sha256').update(t).digest('hex');

class CreateRequestDto {
  @IsString() @MinLength(2) @MaxLength(120) refereeName: string;
  @IsEmail() refereeEmail: string;
  @IsOptional() @IsString() @MaxLength(160) refereeTitle?: string;
  @IsOptional() @IsString() @MaxLength(160) relationship?: string;
  @IsOptional() @IsString() @MaxLength(2000) message?: string;
  @IsArray() @ArrayMaxSize(30) @IsId({ each: true }) applicationIds: string[];
  @IsOptional() @IsDateString() dueDate?: string;
}
class RefereeResponseDto {
  @IsIn(['confirm', 'decline']) action: 'confirm' | 'decline';
  @IsOptional() @IsArray() @ArrayMaxSize(30) @IsString({ each: true }) submittedIds?: string[];
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
}

@Injectable()
export class RecommendationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    private readonly notify: NotifyService,
  ) {}

  private link(token: string) {
    return `${(process.env.PUBLIC_WEB_URL ?? 'http://localhost:3000').replace(/\/$/, '')}/recommend/${token}`;
  }

  private requirePlan(user: AuthUser) {
    if (user.role === 'GU' && !PLANS[user.plan].recommendationRequests) {
      throw new ForbiddenException({ code: 'PLAN_UPGRADE_REQUIRED', requiredPlan: 'PRO', message: 'Recommendation requests come with Pro and Premium.' });
    }
  }

  private async applicationsFor(studentId: string, ids: string[]) {
    return this.prisma.application.findMany({
      where: { studentId, id: { in: ids } },
      select: { id: true, deadline: true, program: { select: { programName: true, catalogLink: true, university: { select: { name: true } } } } },
      orderBy: { deadline: { sort: 'asc', nulls: 'last' } },
    });
  }

  async list(user: AuthUser) {
    const studentId = requireStudent(user);
    const rows = await this.prisma.recommendationRequest.findMany({ where: { studentId }, orderBy: { createdAt: 'desc' } });
    const apps = await this.applicationsFor(studentId, [...new Set(rows.flatMap((r) => r.applicationIds))]);
    const byId = new Map(apps.map((a) => [a.id, a]));
    return rows.map(({ tokenHash: _t, ...r }) => ({
      ...r,
      applications: r.applicationIds.filter((id) => byId.has(id)).map((id) => ({ id, university: byId.get(id)!.program.university.name, program: byId.get(id)!.program.programName, deadline: byId.get(id)!.deadline, submitted: r.submittedIds.includes(id) })),
    }));
  }

  private async sendEmail(r: { refereeName: string; refereeEmail: string; dueDate: Date | null; message: string | null }, studentName: string, token: string, reminder = false) {
    const due = r.dueDate ? ` by ${r.dueDate.toDateString()}` : '';
    await this.mail.send(
      r.refereeEmail,
      reminder ? `Reminder: recommendation for ${studentName}` : `${studentName} has asked you for a recommendation`,
      `Dear ${r.refereeName},

${studentName} is applying for graduate study and has asked whether you could write a recommendation letter${due}.
${r.message ? `\nTheir message:\n"${r.message}"\n` : ''}
This private link shows each university, its deadline and where to submit. You can confirm each one once submitted, or let them know you can't write it:
${this.link(token)}

You don't need an account. Universities send their own upload links; HigherStudy never receives or reads your letter.

HigherStudy`,
    );
  }

  async create(user: AuthUser, dto: CreateRequestDto) {
    this.requirePlan(user);
    const studentId = requireStudent(user);
    const apps = await this.applicationsFor(studentId, dto.applicationIds);
    if (apps.length !== new Set(dto.applicationIds).size) throw new BadRequestException('One or more applications were not found.');
    const open = await this.prisma.recommendationRequest.count({ where: { studentId, status: { in: ['REQUESTED', 'VIEWED', 'IN_PROGRESS'] } } });
    if (open >= 20) throw new BadRequestException('You have 20 open requests. Cancel or wait for some to finish first.');
    const token = randomBytes(24).toString('base64url');
    const due = dto.dueDate ? new Date(dto.dueDate) : null;
    const r = await this.prisma.recommendationRequest.create({
      data: {
        studentId,
        refereeName: dto.refereeName.trim(),
        refereeEmail: dto.refereeEmail.toLowerCase(),
        refereeTitle: dto.refereeTitle,
        relationship: dto.relationship,
        message: dto.message,
        applicationIds: [...new Set(dto.applicationIds)],
        dueDate: due,
        tokenHash: hash(token),
        tokenExpiresAt: new Date(Math.max(Date.now(), due?.getTime() ?? 0) + 90 * DAY),
        lastEmailedAt: new Date(),
      },
    });
    const profile = await this.prisma.studentProfile.findUnique({ where: { id: studentId }, select: { fullName: true } });
    await this.sendEmail(r, profile?.fullName ?? 'A student', token);
    const { tokenHash: _t, ...rest } = r;
    // The link is shown once so the student can also send it personally.
    return { ...rest, link: this.link(token) };
  }

  /** Re-sends the email with a fresh link (the old one stops working). */
  async remind(user: AuthUser, id: string) {
    this.requirePlan(user);
    const studentId = requireStudent(user);
    const r = await this.prisma.recommendationRequest.findFirst({ where: { id, studentId } });
    if (!r) throw new NotFoundException('Request not found');
    if (!['REQUESTED', 'VIEWED', 'IN_PROGRESS'].includes(r.status)) throw new BadRequestException('This request is closed.');
    if (r.lastEmailedAt && Date.now() - r.lastEmailedAt.getTime() < 3 * DAY) throw new BadRequestException('You can send a reminder once every 3 days.');
    const token = randomBytes(24).toString('base64url');
    const updated = await this.prisma.recommendationRequest.update({
      where: { id },
      data: { tokenHash: hash(token), tokenExpiresAt: new Date(Math.max(Date.now(), r.dueDate?.getTime() ?? 0) + 90 * DAY), lastEmailedAt: new Date() },
    });
    const profile = await this.prisma.studentProfile.findUnique({ where: { id: studentId }, select: { fullName: true } });
    await this.sendEmail(updated, profile?.fullName ?? 'A student', token, true);
    return { ok: true, link: this.link(token) };
  }

  async cancel(user: AuthUser, id: string) {
    const studentId = requireStudent(user);
    const { count } = await this.prisma.recommendationRequest.updateMany({ where: { id, studentId }, data: { status: 'CANCELLED', tokenExpiresAt: new Date() } });
    if (!count) throw new NotFoundException('Request not found');
    return { ok: true };
  }

  // ---------------------------------------------------------------- referee (public)

  private async byToken(token: string) {
    if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) throw new NotFoundException('This link is not valid.');
    const r = await this.prisma.recommendationRequest.findUnique({ where: { tokenHash: hash(token) }, include: { student: { select: { fullName: true, userId: true } } } });
    if (!r) throw new NotFoundException('This link is not valid. Ask the student to send a new one.');
    if (r.status === 'CANCELLED' || r.tokenExpiresAt < new Date()) throw new GoneException('This request has been closed or the link has expired.');
    return r;
  }

  async view(token: string) {
    const r = await this.byToken(token);
    if (r.status === 'REQUESTED') await this.prisma.recommendationRequest.update({ where: { id: r.id }, data: { status: 'VIEWED' } });
    const apps = await this.applicationsFor(r.studentId, r.applicationIds);
    return {
      studentName: r.student.fullName,
      refereeName: r.refereeName,
      message: r.message,
      dueDate: r.dueDate,
      status: r.status === 'REQUESTED' ? 'VIEWED' : r.status,
      items: apps.map((a) => ({ id: a.id, university: a.program.university.name, program: a.program.programName, deadline: a.deadline, link: a.program.catalogLink, submitted: r.submittedIds.includes(a.id) })),
    };
  }

  async respond(token: string, dto: RefereeResponseDto) {
    const r = await this.byToken(token);
    if (r.status === 'DECLINED') throw new BadRequestException('You already declined this request.');
    const name = r.refereeName;
    if (dto.action === 'decline') {
      await this.prisma.recommendationRequest.update({ where: { id: r.id }, data: { status: 'DECLINED', refereeNote: dto.note, respondedAt: new Date() } });
      await this.notify.send(r.student.userId, { kind: 'RECOMMENDATION', title: `${name} can't write your recommendation`, body: dto.note ? `Their note: "${dto.note}"` : 'Consider asking another referee soon.', link: '/recommendations' });
      return { ok: true, status: 'DECLINED' };
    }
    const submitted = (dto.submittedIds ?? []).filter((id) => r.applicationIds.includes(id));
    const all = [...new Set([...r.submittedIds, ...submitted])];
    const status = all.length >= r.applicationIds.length ? 'COMPLETED' : 'IN_PROGRESS';
    await this.prisma.recommendationRequest.update({ where: { id: r.id }, data: { submittedIds: all, status, refereeNote: dto.note ?? r.refereeNote, respondedAt: new Date() } });
    const fresh = all.length - r.submittedIds.length;
    if (fresh > 0 || status !== r.status) {
      await this.notify.send(r.student.userId, {
        kind: 'RECOMMENDATION',
        title: status === 'COMPLETED' ? `${name} has submitted all your recommendations` : `${name} submitted ${fresh} recommendation${fresh === 1 ? '' : 's'}`,
        body: `${all.length} of ${r.applicationIds.length} confirmed.${dto.note ? ` Note: "${dto.note}"` : ''}`,
        link: '/recommendations',
      });
    }
    return { ok: true, status, submittedIds: all };
  }
}

@Controller('recommendations')
export class RecommendationsController {
  constructor(private readonly svc: RecommendationsService) {}

  @Get() list(@CurrentUser() u: AuthUser) {
    return this.svc.list(u);
  }
  @Post() create(@CurrentUser() u: AuthUser, @Body() dto: CreateRequestDto) {
    return this.svc.create(u, dto);
  }
  @HttpCode(200) @Post(':id/remind') remind(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.svc.remind(u, id);
  }
  @HttpCode(200) @Post(':id/cancel') cancel(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.svc.cancel(u, id);
  }
}

/** No account: the token in the link is the credential. Tight rate limits. */
@Public()
@Throttle({ default: { limit: 30, ttl: 60_000 } })
@Controller('public/recommendations')
export class RefereeController {
  constructor(private readonly svc: RecommendationsService) {}

  @Get(':token') view(@Param('token') token: string) {
    return this.svc.view(token);
  }
  @HttpCode(200) @Post(':token') respond(@Param('token') token: string, @Body() dto: RefereeResponseDto) {
    return this.svc.respond(token, dto);
  }
}

@Module({ controllers: [RecommendationsController, RefereeController], providers: [RecommendationsService] })
export class RecommendationsModule {}
