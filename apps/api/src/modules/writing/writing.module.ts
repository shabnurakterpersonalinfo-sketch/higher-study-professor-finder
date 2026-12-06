/**
 * SOP / CV / email drafts with reviews. Every plan gets the rule-based check
 * and templates; Pro and Premium get AI drafts and AI reviews (monthly quota).
 */
import { Body, Controller, Delete, ForbiddenException, Get, HttpCode, Injectable, Logger, Module, NotFoundException, Param, Patch, Post } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { AiService } from '../../common/ai/ai.service';
import { AuthUser, CurrentUser } from '../../common/decorators';
import { PrismaService } from '../../common/prisma/prisma.service';
import { requireStudent } from '../../common/student';
import { IsId } from '../../common/validators';
import { DraftKind, Review, ReviewContext, reviewDraft } from './review-rules';
import { cvTemplate, emailTemplate, sopTemplate, TemplateInput } from './templates';

const KINDS = ['SOP', 'CV', 'EMAIL'] as const;
const MAX_CONTENT = 30_000;

class CreateDraftDto {
  @IsIn([...KINDS]) kind: DraftKind;
  @IsString() @MinLength(1) @MaxLength(160) title: string;
  @IsOptional() @IsString() @MaxLength(MAX_CONTENT) content?: string;
  @IsOptional() @IsId() programId?: string;
  @IsOptional() @IsId() professorId?: string;
}
class UpdateDraftDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(160) title?: string;
  @IsOptional() @IsString() @MaxLength(MAX_CONTENT) content?: string;
  @IsOptional() @IsId() programId?: string | null;
  @IsOptional() @IsId() professorId?: string | null;
}
class ReviewDto {
  @IsIn(['rules', 'ai']) engine: 'rules' | 'ai';
}
class GenerateDto {
  @IsIn([...KINDS]) kind: DraftKind;
  @IsOptional() @IsId() programId?: string;
  @IsOptional() @IsId() professorId?: string;
}

const LABEL: Record<DraftKind, string> = { SOP: 'statement of purpose', CV: 'academic CV', EMAIL: 'first email to a professor' };

@Injectable()
export class WritingService {
  private readonly log = new Logger(WritingService.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly ai: AiService,
  ) {}

  private async owned(user: AuthUser, id: string) {
    const studentId = requireStudent(user);
    const d = await this.prisma.writingDraft.findFirst({ where: { id, studentId } });
    if (!d) throw new NotFoundException('Draft not found');
    return d;
  }

  /** Everything the reviewer and generator know about the student and target. */
  private async context(user: AuthUser, programId?: string | null, professorId?: string | null) {
    const studentId = requireStudent(user);
    const [profile, program, professor] = await Promise.all([
      this.prisma.studentProfile.findUnique({ where: { id: studentId } }),
      programId ? this.prisma.program.findUnique({ where: { id: programId }, include: { university: { select: { name: true } } } }) : null,
      professorId ? this.prisma.professor.findUnique({ where: { id: professorId }, include: { university: { select: { name: true } } } }) : null,
    ]);
    if (programId && !program) throw new NotFoundException('Program not found');
    if (professorId && !professor) throw new NotFoundException('Professor not found');
    const review: ReviewContext = {
      programName: program?.programName,
      universityName: program?.university.name ?? professor?.university.name,
      professorName: professor?.name,
      professorAreas: professor?.researchAreas,
      interests: profile?.researchInterests ?? [],
    };
    const template: TemplateInput = {
      studentName: profile?.fullName ?? 'Your name',
      major: profile?.undergradMajor,
      institution: profile?.undergradInstitution,
      cgpa: profile?.cgpa,
      cgpaScale: profile?.cgpaScale,
      interests: profile?.researchInterests ?? [],
      targetDegree: profile?.targetDegree,
      intake: profile?.targetIntake,
      programName: program?.programName,
      universityName: review.universityName,
      professorName: professor?.name,
      professorAreas: professor?.researchAreas,
    };
    return { review, template, profile, program, professor };
  }

  list(user: AuthUser) {
    const studentId = requireStudent(user);
    return this.prisma.writingDraft.findMany({
      where: { studentId },
      orderBy: { updatedAt: 'desc' },
      select: { id: true, kind: true, title: true, programId: true, professorId: true, updatedAt: true, createdAt: true, content: true, reviews: { orderBy: { createdAt: 'desc' }, take: 1, select: { score: true, engine: true, createdAt: true } } },
    });
  }

  async get(user: AuthUser, id: string) {
    const d = await this.owned(user, id);
    const reviews = await this.prisma.draftReview.findMany({ where: { draftId: id }, orderBy: { createdAt: 'desc' }, take: 10 });
    return { ...d, reviews };
  }

  async create(user: AuthUser, dto: CreateDraftDto) {
    const studentId = requireStudent(user);
    await this.context(user, dto.programId, dto.professorId); // validates the links
    const count = await this.prisma.writingDraft.count({ where: { studentId } });
    if (count >= 100) throw new ForbiddenException('You have 100 drafts. Delete some before adding more.');
    return this.prisma.writingDraft.create({ data: { ...dto, content: dto.content ?? '', studentId } });
  }

  async update(user: AuthUser, id: string, dto: UpdateDraftDto) {
    await this.owned(user, id);
    if (dto.programId || dto.professorId) await this.context(user, dto.programId, dto.professorId);
    return this.prisma.writingDraft.update({ where: { id }, data: dto });
  }

  async remove(user: AuthUser, id: string) {
    await this.owned(user, id);
    await this.prisma.writingDraft.delete({ where: { id } });
    return { ok: true };
  }

  async usage(user: AuthUser) {
    return this.ai.usage(user.id, user.plan);
  }

  async review(user: AuthUser, id: string, engine: 'rules' | 'ai') {
    const d = await this.owned(user, id);
    const { review: ctx } = await this.context(user, d.programId, d.professorId);
    const rules = reviewDraft(d.kind as DraftKind, d.content, ctx);
    let result: Review = rules;
    let used: 'rules' | 'ai' = 'rules';
    if (engine === 'ai') {
      if (rules.wordCount < 40) throw new ForbiddenException('Write a few paragraphs before asking for an AI review.');
      if (!(await this.ai.reserve(user.id, user.plan, user.role !== 'GU'))) {
        throw new ForbiddenException(
          this.ai.available
            ? { code: 'PLAN_UPGRADE_REQUIRED', requiredPlan: 'PRO', message: 'AI reviews come with Pro and Premium. You have used this month’s reviews, or your plan does not include them.' }
            : { code: 'AI_UNAVAILABLE', message: 'AI review is not switched on yet. Use the instant check for now.' },
        );
      }
      try {
        result = await this.aiReview(d.kind as DraftKind, d.content, ctx, rules);
        used = 'ai';
      } catch (e) {
        await this.ai.refund(user.id);
        this.log.warn(`AI review failed, falling back to rules: ${(e as Error).message}`);
      }
    }
    return this.prisma.draftReview.create({ data: { draftId: id, engine: used, score: result.score, feedback: result as unknown as Prisma.InputJsonValue } });
  }

  private async aiReview(kind: DraftKind, text: string, ctx: ReviewContext, rules: Review): Promise<Review> {
    const system = `You review graduate-admission writing for students from Bangladesh applying to the US, UK, Canada and Australia. Be specific and kind. Never rewrite the whole text; point to what to change. Reply with JSON only: {"score": 0-100, "summary": "one or two sentences", "strengths": ["..."], "issues": [{"severity": "high"|"medium"|"low", "text": "what to change and how"}]}. At most 4 strengths and 8 issues.`;
    const user = `Document type: ${LABEL[kind]}
Target: ${[ctx.programName, ctx.universityName].filter(Boolean).join(', ') || 'not specified'}
${ctx.professorName ? `Professor: ${ctx.professorName}; research: ${(ctx.professorAreas ?? []).join(', ')}` : ''}
Student's research interests: ${(ctx.interests ?? []).join(', ') || 'not specified'}
Automatic checks already found: ${rules.issues.map((i) => i.text).join(' ') || 'nothing'}

<document>
${text.slice(0, 20_000)}
</document>`;
    const raw = await this.ai.complete(system, user, 1200);
    const json = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1)) as Partial<Review>;
    const sev = (s: unknown): 'high' | 'medium' | 'low' => (s === 'high' || s === 'low' ? s : 'medium');
    return {
      score: Math.max(0, Math.min(100, Math.round(Number(json.score) || rules.score))),
      summary: String(json.summary ?? rules.summary).slice(0, 600),
      wordCount: rules.wordCount,
      strengths: (json.strengths ?? []).slice(0, 4).map(String),
      issues: (json.issues ?? []).slice(0, 8).map((i) => ({ severity: sev(i?.severity), text: String(i?.text ?? '').slice(0, 500) })).filter((i) => i.text),
    };
  }

  /** A first draft: AI on Pro/Premium (if configured), otherwise a filled-in template. */
  async generate(user: AuthUser, dto: GenerateDto) {
    const { template, professor, program } = await this.context(user, dto.programId, dto.professorId);
    const tpl = dto.kind === 'EMAIL' ? emailTemplate(template) : dto.kind === 'SOP' ? sopTemplate(template) : cvTemplate(template);
    if (dto.kind === 'CV' || !(await this.ai.reserve(user.id, user.plan, user.role !== 'GU'))) {
      return { engine: 'template' as const, ...tpl, aiAvailable: this.ai.available };
    }
    try {
      const system = `You help a student from Bangladesh write a ${LABEL[dto.kind]} for graduate admission. Use only facts given; put [brackets] where the student must add a detail you don't have. Plain, confident English, no clichés ("since childhood", "passion"). ${dto.kind === 'EMAIL' ? '150-220 words, ends with one clear question and says the CV is attached.' : '5 paragraphs, about 850 words.'} Reply with the text only.`;
      const facts = JSON.stringify({
        student: { name: template.studentName, major: template.major, institution: template.institution, cgpa: template.cgpa && `${template.cgpa}/${template.cgpaScale ?? 4}`, interests: template.interests, targetDegree: template.targetDegree, intake: template.intake },
        program: program && { name: program.programName, university: program.university.name },
        professor: professor && { name: professor.name, university: professor.university.name, researchAreas: professor.researchAreas, hIndex: professor.hIndex },
      });
      const content = await this.ai.complete(system, facts, dto.kind === 'EMAIL' ? 600 : 1800);
      return { engine: 'ai' as const, title: tpl.title, content, aiAvailable: true };
    } catch (e) {
      await this.ai.refund(user.id);
      this.log.warn(`AI draft failed: ${(e as Error).message}`);
      return { engine: 'template' as const, ...tpl, aiAvailable: true };
    }
  }
}

@Controller('writing')
export class WritingController {
  constructor(private readonly svc: WritingService) {}

  @Get('drafts') list(@CurrentUser() u: AuthUser) {
    return this.svc.list(u);
  }
  @Get('usage') usage(@CurrentUser() u: AuthUser) {
    return this.svc.usage(u);
  }
  @HttpCode(200) @Post('generate') generate(@CurrentUser() u: AuthUser, @Body() dto: GenerateDto) {
    return this.svc.generate(u, dto);
  }
  @Post('drafts') create(@CurrentUser() u: AuthUser, @Body() dto: CreateDraftDto) {
    return this.svc.create(u, dto);
  }
  @Get('drafts/:id') get(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.svc.get(u, id);
  }
  @Patch('drafts/:id') update(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() dto: UpdateDraftDto) {
    return this.svc.update(u, id, dto);
  }
  @Delete('drafts/:id') remove(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.svc.remove(u, id);
  }
  @HttpCode(200) @Post('drafts/:id/review') review(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() dto: ReviewDto) {
    return this.svc.review(u, id, dto.engine);
  }
}

@Module({ controllers: [WritingController], providers: [WritingService] })
export class WritingModule {}
