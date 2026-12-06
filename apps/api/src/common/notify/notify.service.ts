import { Global, Injectable, Module } from '@nestjs/common';
import { MailService } from '../mail/mail.service';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Notification kinds and whether the student can turn off their emails.
 * In-app notifications are always kept (they are the record in the bell menu).
 */
export const NOTIFICATION_KINDS = {
  APPLICATION_DEADLINE: { label: 'Application deadlines', body: '14, 7 and 1 day before a deadline you track', optional: true },
  SCHOLARSHIP_DEADLINE: { label: 'Scholarship deadlines', body: 'For scholarships you follow', optional: true },
  OUTREACH_FOLLOWUP: { label: 'Professor follow-ups', body: 'When an email has had no reply for 7 days', optional: true },
  RECOMMENDATION: { label: 'Recommendation letters', body: 'When a referee confirms, declines or is due', optional: true },
  VISA_MILESTONE: { label: 'Visa reminders', body: 'Appointment, bank solvency and passport dates', optional: true },
  PRODUCT_NEWS: { label: 'New features', body: 'Occasional news about HigherStudy', optional: true },
  PAYMENT: { label: 'Payments and plan', body: 'Receipts and plan expiry. Always sent.', optional: false },
} as const;
export type NotificationKind = keyof typeof NOTIFICATION_KINDS;

export type NotificationPrefs = { email?: Partial<Record<NotificationKind, boolean>> };

export function emailAllowed(prefs: unknown, kind: string): boolean {
  const k = kind as NotificationKind;
  if (!NOTIFICATION_KINDS[k]?.optional) return true;
  const p = (prefs ?? {}) as NotificationPrefs;
  return p.email?.[k] !== false;
}

@Injectable()
export class NotifyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
  ) {}

  /**
   * Writes an in-app notification (once per dedupeKey) and emails it if the
   * student allows that kind. Returns false when it was already sent.
   */
  async send(userId: string, n: { kind: NotificationKind; title: string; body: string; link: string; dedupeKey?: string }) {
    const created = await this.prisma.notification
      .create({ data: { userId, ...n } })
      .then(() => true)
      .catch((e: { code?: string }) => {
        if (e.code === 'P2002') return false;
        throw e;
      });
    if (!created) return false;
    const u = await this.prisma.user.findUnique({ where: { id: userId }, select: { email: true, isActive: true, notificationPrefs: true } });
    if (u?.isActive && emailAllowed(u.notificationPrefs, n.kind)) {
      const base = process.env.PUBLIC_WEB_URL ?? 'http://localhost:3000';
      await this.mail.send(u.email, n.title, `${n.body}\n\nOpen HigherStudy: ${base}${n.link}\n\nChange which emails you get in Settings → Notifications.`);
    }
    return true;
  }
}

@Global()
@Module({ providers: [NotifyService], exports: [NotifyService] })
export class NotifyModule {}
