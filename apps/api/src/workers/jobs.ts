import { Injectable, Logger } from '@nestjs/common';
import { CacheService } from '../common/cache/cache.service';
import { MailService } from '../common/mail/mail.service';
import { NotificationKind, NotifyService } from '../common/notify/notify.service';
import { PrismaService } from '../common/prisma/prisma.service';

export const QUEUES = {
  OUTREACH: 'hs-outreach-reminders',
  VISA: 'hs-visa-milestones',
  PLANS: 'hs-plan-expiry',
  SESSIONS: 'hs-session-cleanup',
  DEADLINES: 'hs-deadline-reminders',
  RECOMMENDATIONS: 'hs-recommendation-reminders',
} as const;

const DAY = 86_400_000;
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const ymd = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Job bodies. Kept free of BullMQ so they can be unit-tested and run by hand.
 * Every notification has a `dedupeKey`, so a retried or re-run job never
 * notifies the same person about the same thing twice.
 */
@Injectable()
export class JobsService {
  private readonly log = new Logger(JobsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    private readonly cache: CacheService,
    private readonly notifier: NotifyService,
  ) {}

  /** In-app once per dedupeKey; email only if the student allows this kind (Settings → Notifications). */
  private notify(userId: string, _email: string, n: { kind: string; title: string; body: string; link: string; dedupeKey: string }) {
    return this.notifier.send(userId, { ...n, kind: n.kind as NotificationKind });
  }

  /**
   * Application deadlines (14/7/1 days), offer reply-by dates (7/1) and
   * deadlines of scholarships the student follows (14/7/1).
   */
  async deadlineReminders(now = new Date()) {
    const today = startOfDay(now);
    const win = (d: number) => ({ gte: new Date(today.getTime() + d * DAY), lt: new Date(today.getTime() + (d + 1) * DAY) });
    let sent = 0;
    for (const d of [14, 7, 1]) {
      const apps = await this.prisma.application.findMany({
        where: { deadline: win(d), status: { in: ['NOT_STARTED', 'PREPARING'] } },
        include: { program: { select: { programName: true, university: { select: { name: true } } } }, student: { select: { user: { select: { id: true, email: true, isActive: true } } } } },
      });
      for (const a of apps) {
        if (!a.student.user.isActive) continue;
        if (await this.notify(a.student.user.id, a.student.user.email, {
          kind: 'APPLICATION_DEADLINE',
          title: `${a.program.university.name} deadline in ${d} day${d === 1 ? '' : 's'}`,
          body: `${a.program.programName} closes on ${a.deadline!.toDateString()}. Check your document checklist before you submit.`,
          link: `/applications?open=${a.id}`,
          dedupeKey: `deadline:${a.id}:${d}:${ymd(a.deadline!)}`,
        })) sent++;
      }
      const tracks = await this.prisma.scholarshipTrack.findMany({
        where: { status: { in: ['INTERESTED', 'APPLYING'] }, scholarship: { isActive: true, deadline: win(d) } },
        include: { scholarship: { select: { name: true, deadline: true } }, student: { select: { user: { select: { id: true, email: true, isActive: true } } } } },
      });
      for (const t of tracks) {
        if (!t.student.user.isActive) continue;
        if (await this.notify(t.student.user.id, t.student.user.email, {
          kind: 'SCHOLARSHIP_DEADLINE',
          title: `${t.scholarship.name} closes in ${d} day${d === 1 ? '' : 's'}`,
          body: `The deadline is ${t.scholarship.deadline!.toDateString()}. Check the official page for the documents it needs.`,
          link: '/scholarships',
          dedupeKey: `scholarship:${t.id}:${d}:${ymd(t.scholarship.deadline!)}`,
        })) sent++;
      }
    }
    for (const d of [7, 1]) {
      const offers = await this.prisma.application.findMany({
        where: { offerDeadline: win(d), status: 'ACCEPTED' },
        include: { program: { select: { university: { select: { name: true } } } }, student: { select: { user: { select: { id: true, email: true, isActive: true } } } } },
      });
      for (const a of offers) {
        if (await this.notify(a.student.user.id, a.student.user.email, {
          kind: 'APPLICATION_DEADLINE',
          title: `Reply to ${a.program.university.name}'s offer within ${d} day${d === 1 ? '' : 's'}`,
          body: `The reply-by date is ${a.offerDeadline!.toDateString()}. Compare your offers in Applications → Costs.`,
          link: '/applications/costs',
          dedupeKey: `offer:${a.id}:${d}:${ymd(a.offerDeadline!)}`,
        })) sent++;
      }
    }
    this.log.log(`deadline reminders: ${sent} sent`);
    return { sent };
  }

  /** Reminds referees 5 days before the due date (once), and tells the student when a due date passes unfinished. */
  async recommendationReminders(now = new Date()) {
    const open = { in: ['REQUESTED', 'VIEWED', 'IN_PROGRESS'] };
    const soon = await this.prisma.recommendationRequest.findMany({
      where: { status: open, dueDate: { gte: now, lt: new Date(now.getTime() + 5 * DAY) }, OR: [{ lastEmailedAt: null }, { lastEmailedAt: { lt: new Date(now.getTime() - 4 * DAY) } }] },
      include: { student: { select: { fullName: true } } },
    });
    for (const r of soon) {
      // The referee link isn't stored (only its hash); the reminder points them to their original email.
      await this.mail.send(
        r.refereeEmail,
        `Reminder: recommendation for ${r.student.fullName} due ${r.dueDate!.toDateString()}`,
        `Dear ${r.refereeName},\n\nA quick reminder that ${r.student.fullName}'s recommendation is due on ${r.dueDate!.toDateString()}. The private link is in the first email we sent you; if you can't find it, reply to ${r.student.fullName} and they can send a new one.\n\nThank you,\nHigherStudy`,
      );
      await this.prisma.recommendationRequest.update({ where: { id: r.id }, data: { lastEmailedAt: now } });
    }
    const overdue = await this.prisma.recommendationRequest.findMany({
      where: { status: open, dueDate: { lt: startOfDay(now), gte: new Date(startOfDay(now).getTime() - DAY) } },
      include: { student: { select: { userId: true } } },
    });
    for (const r of overdue) {
      await this.notifier.send(r.student.userId, {
        kind: 'RECOMMENDATION',
        title: `${r.refereeName}'s recommendation is past its due date`,
        body: `${r.submittedIds.length} of ${r.applicationIds.length} confirmed. Send a reminder or ask another referee.`,
        link: '/recommendations',
        dedupeKey: `lor-overdue:${r.id}`,
      });
    }
    return { reminded: soon.length, overdue: overdue.length };
  }

  /** Spec §6.1 — outreach still MAILED ≥7 days after emailSentTime → nudge the student to follow up. */
  async outreachFollowUps(now = new Date()) {
    const cutoff = new Date(now.getTime() - 7 * DAY);
    const due = await this.prisma.professorOutreach.findMany({
      where: {
        replyStatus: 'MAILED',
        emailSentTime: { lte: cutoff },
        OR: [{ nextReminderAt: null }, { nextReminderAt: { lte: now } }],
      },
      include: {
        professor: { select: { name: true, university: { select: { name: true } } } },
        student: { select: { user: { select: { id: true, email: true, isActive: true } } } },
      },
      take: 5000,
    });
    let sent = 0;
    for (const o of due) {
      const u = o.student.user;
      if (!u.isActive) continue;
      const since = Math.floor((now.getTime() - (o.reminderSentTime ?? o.emailSentTime!).getTime()) / DAY);
      const ok = await this.notify(u.id, u.email, {
        kind: 'OUTREACH_FOLLOWUP',
        title: `Follow up with ${o.professor.name}`,
        body: `It's been ${since} days since you emailed ${o.professor.name} (${o.professor.university.name}) with no reply. A short, polite follow-up often helps.`,
        link: `/email-tracker?open=${o.id}`,
        dedupeKey: `outreach:${o.id}:${ymd(o.nextReminderAt ?? o.emailSentTime!)}`,
      });
      if (ok) {
        sent++;
        await this.cache.invalidateStudent(u.id);
      }
    }
    this.log.log(`outreach follow-ups: ${due.length} due, ${sent} notified`);
    return { due: due.length, sent };
  }

  /** Spec §6.2 — visa appointment / bank solvency (and passport) expiry at 14, 7 and 1 day(s). */
  async visaMilestones(now = new Date(), offsets = [14, 7, 1]) {
    const today = startOfDay(now);
    const windows = offsets.map((d) => ({ d, from: new Date(today.getTime() + d * DAY), to: new Date(today.getTime() + (d + 1) * DAY) }));
    const fields = [
      { key: 'visaAppointmentDate', label: 'Visa appointment' },
      { key: 'bankSolvencyExpiryDate', label: 'Bank solvency certificate expires' },
      { key: 'passportExpiryDate', label: 'Passport expires' },
    ] as const;

    let sent = 0;
    for (const f of fields) {
      for (const w of windows) {
        const rows = await this.prisma.visaReminder.findMany({
          where: { notificationEnabled: true, [f.key]: { gte: w.from, lt: w.to } },
          include: { student: { select: { user: { select: { id: true, email: true, isActive: true } } } } },
        });
        for (const r of rows) {
          const u = r.student.user;
          if (!u.isActive) continue;
          const when = r[f.key] as Date;
          const ok = await this.notify(u.id, u.email, {
            kind: 'VISA_MILESTONE',
            title: `${f.label} in ${w.d} day${w.d === 1 ? '' : 's'}`,
            body: `${f.label} on ${when.toDateString()} (${r.targetCountry}). This is a reminder you set in HigherStudy; confirm details with the embassy or consulate.`,
            link: '/visa',
            dedupeKey: `visa:${r.id}:${f.key}:${w.d}:${ymd(when)}`,
          });
          if (ok) sent++;
        }
      }
    }
    this.log.log(`visa milestones: ${sent} notified`);
    return { sent };
  }

  /** Downgrade paid plans whose validity has lapsed (and evict their RBAC cache). */
  /** Deletes sessions that ended more than 30 days ago (kept a while for the audit trail). */
  async purgeSessions(now = new Date()) {
    const cutoff = new Date(now.getTime() - 30 * DAY);
    const { count } = await this.prisma.session.deleteMany({
      where: { OR: [{ expiresAt: { lt: cutoff } }, { revokedAt: { lt: cutoff } }] },
    });
    return { deleted: count };
  }

  async expirePlans(now = new Date()) {
    const expired = await this.prisma.user.findMany({
      where: { role: 'GU', plan: { not: 'FREE' }, planExpiresAt: { lt: now } },
      select: { id: true, email: true, plan: true },
    });
    for (const u of expired) {
      await this.prisma.user.update({ where: { id: u.id }, data: { plan: 'FREE', planExpiresAt: null } });
      await this.cache.invalidateUserRole(u.id);
      await this.notify(u.id, u.email, {
        kind: 'PAYMENT',
        title: `Your ${u.plan} plan has expired`,
        body: 'Your account is now on the Free plan. Renew any time from Purchase Plan.',
        link: '/purchase-plan',
        dedupeKey: `plan-expired:${u.id}:${ymd(now)}`,
      });
    }
    return { downgraded: expired.length };
  }
}
