/**
 * Document vault: transcripts, certificates, test reports, passport copy, CV,
 * SOP. Files are stored in Postgres (DocumentBlob) so they survive redeploys
 * on hosts without persistent disks, and are only ever served to their owner.
 */
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  ParseFilePipeBuilder,
  Patch,
  Post,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { createHash } from 'crypto';
import { Response } from 'express';
import { IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { AuthUser, CurrentUser } from '../../common/decorators';
import { PLANS } from '../../common/plans';
import { PrismaService } from '../../common/prisma/prisma.service';
import { requireStudent } from '../../common/student';

export const DOC_KINDS = ['TRANSCRIPT', 'DEGREE_CERTIFICATE', 'TEST_REPORT', 'PASSPORT', 'CV', 'SOP', 'FINANCIAL', 'PUBLICATION', 'RECOMMENDATION', 'OTHER'] as const;
export const MAX_DOC_BYTES = 10 * 1024 * 1024;

/** Accepted formats, recognised by their first bytes (the browser's MIME type is not trusted). */
export function sniffFile(buf: Buffer, fileName: string): { mime: string; ext: string } | null {
  const head = buf.subarray(0, 8);
  if (head.subarray(0, 5).toString('latin1') === '%PDF-') return { mime: 'application/pdf', ext: 'pdf' };
  if (head[0] === 0x89 && head.subarray(1, 4).toString('latin1') === 'PNG') return { mime: 'image/png', ext: 'png' };
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg' };
  if (head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04 && /\.docx$/i.test(fileName)) {
    return { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', ext: 'docx' };
  }
  return null;
}

/** Keeps a readable name but removes anything that could break the download header. */
export const safeFileName = (n: string) => n.replace(/[^\w.\- ()]+/g, '_').replace(/\s+/g, ' ').trim().slice(0, 120) || 'document';

class UploadDto {
  @IsIn([...DOC_KINDS]) kind: string;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(120) title?: string;
}
class RenameDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(120) title?: string;
  @IsOptional() @IsIn([...DOC_KINDS]) kind?: string;
}

const LIST_FIELDS = { id: true, kind: true, title: true, fileName: true, mimeType: true, sizeBytes: true, createdAt: true } as const;

@Injectable()
export class DocumentsService {
  constructor(private readonly prisma: PrismaService) {}

  private async used(studentId: string) {
    const agg = await this.prisma.studentDocument.aggregate({ where: { studentId }, _sum: { sizeBytes: true }, _count: true });
    return { bytes: agg._sum.sizeBytes ?? 0, count: agg._count };
  }

  async list(user: AuthUser) {
    const studentId = requireStudent(user);
    const [items, used] = await Promise.all([this.prisma.studentDocument.findMany({ where: { studentId }, orderBy: [{ kind: 'asc' }, { createdAt: 'desc' }], select: LIST_FIELDS }), this.used(studentId)]);
    return { items, usage: { usedBytes: used.bytes, limitBytes: PLANS[user.plan].vaultBytes, count: used.count } };
  }

  async upload(user: AuthUser, dto: UploadDto, file: Express.Multer.File) {
    const studentId = requireStudent(user);
    const limit = PLANS[user.plan].vaultBytes;
    if (!limit && user.role === 'GU') throw new ForbiddenException({ code: 'PLAN_UPGRADE_REQUIRED', requiredPlan: 'STARTER', message: 'The document vault comes with the Starter plan and above.' });
    const kind = sniffFile(file.buffer, file.originalname);
    if (!kind) throw new BadRequestException('Upload a PDF, JPG, PNG or Word (.docx) file.');
    const used = await this.used(studentId);
    if (user.role === 'GU' && used.bytes + file.size > limit) {
      throw new ForbiddenException({ code: 'PLAN_LIMIT', message: `Your vault is full (${Math.round(limit / 1048576)} MB on your plan). Delete a file or upgrade.` });
    }
    const fileName = safeFileName(file.originalname);
    const sha256 = createHash('sha256').update(file.buffer).digest('hex');
    const dup = await this.prisma.studentDocument.findFirst({ where: { studentId, sha256 }, select: { id: true, title: true } });
    if (dup) throw new BadRequestException(`You already uploaded this file as "${dup.title}".`);
    return this.prisma.studentDocument.create({
      data: {
        studentId,
        kind: dto.kind,
        title: dto.title?.trim() || fileName.replace(/\.[^.]+$/, ''),
        fileName,
        mimeType: kind.mime,
        sizeBytes: file.size,
        sha256,
        blob: { create: { data: file.buffer } },
      },
      select: LIST_FIELDS,
    });
  }

  async download(user: AuthUser, id: string, res: Response) {
    const studentId = requireStudent(user);
    const doc = await this.prisma.studentDocument.findFirst({ where: { id, studentId }, include: { blob: true } });
    if (!doc?.blob) throw new NotFoundException('Document not found');
    res.setHeader('Content-Type', doc.mimeType);
    res.setHeader('Content-Length', String(doc.blob.data.length));
    res.setHeader('Content-Disposition', `attachment; filename="${doc.fileName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.end(Buffer.from(doc.blob.data));
  }

  async update(user: AuthUser, id: string, dto: RenameDto) {
    const studentId = requireStudent(user);
    const { count } = await this.prisma.studentDocument.updateMany({ where: { id, studentId }, data: dto });
    if (!count) throw new NotFoundException('Document not found');
    return this.prisma.studentDocument.findUnique({ where: { id }, select: LIST_FIELDS });
  }

  async remove(user: AuthUser, id: string) {
    const studentId = requireStudent(user);
    const { count } = await this.prisma.studentDocument.deleteMany({ where: { id, studentId } });
    if (!count) throw new NotFoundException('Document not found');
    return { ok: true };
  }
}

@Controller('documents')
export class DocumentsController {
  constructor(private readonly svc: DocumentsService) {}

  @Get() list(@CurrentUser() u: AuthUser) {
    return this.svc.list(u);
  }
  @Post()
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_DOC_BYTES, files: 1 } }))
  upload(
    @CurrentUser() u: AuthUser,
    @Body() dto: UploadDto,
    @UploadedFile(new ParseFilePipeBuilder().addMaxSizeValidator({ maxSize: MAX_DOC_BYTES }).build({ fileIsRequired: true })) file: Express.Multer.File,
  ) {
    return this.svc.upload(u, dto, file);
  }
  @Get(':id/file') download(@CurrentUser() u: AuthUser, @Param('id') id: string, @Res() res: Response) {
    return this.svc.download(u, id, res);
  }
  @Patch(':id') update(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() dto: RenameDto) {
    return this.svc.update(u, id, dto);
  }
  @Delete(':id') remove(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.svc.remove(u, id);
  }
}

@Module({ controllers: [DocumentsController], providers: [DocumentsService] })
export class DocumentsModule {}
