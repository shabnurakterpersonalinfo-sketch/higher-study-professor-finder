/**
 * Importer integration test against a real Postgres (seeded from prisma/seed-data),
 * with the providers' HTTP replaced by the recorded samples in src/sync/__fixtures__.
 *   DATABASE_URL=… REDIS_URL=… npx ts-node test/sync-integration.ts
 * Checks: matching to seed rows, creation, provenance, registers, idempotency, reminders.
 */
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { readFileSync } from 'fs';
import { join } from 'path';
import { CacheModule } from '../src/common/cache/cache.service';
import { MailModule } from '../src/common/mail/mail.service';
import { NotifyModule } from '../src/common/notify/notify.service';
import { PrismaModule, PrismaService } from '../src/common/prisma/prisma.service';
import { DirectorySyncService } from '../src/sync/directory-sync.service';
import { PoliteHttp } from '../src/sync/http';
import { JobsService } from '../src/workers/jobs';

@Module({ imports: [ConfigModule.forRoot({ isGlobal: true }), PrismaModule, CacheModule, MailModule, NotifyModule], providers: [DirectorySyncService, JobsService] })
class TestModule {}

const fx = (f: string) => readFileSync(join(__dirname, '../src/sync/__fixtures__', f), 'utf8');
const json = (o: unknown) => new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } });
let pass = 0;
let fail = 0;
const check = (name: string, cond: boolean, detail?: unknown) => {
  if (cond) (pass++, console.log(`  ✓ ${name}`));
  else (fail++, console.log(`  ✗ ${name}`, detail ?? ''));
};

const fakeFetch = async (url: string): Promise<Response> => {
  const u = new URL(url);
  if (u.host === 'api.openalex.org' && u.pathname === '/institutions') {
    const cc = /country_code:(\w\w)/.exec(u.searchParams.get('filter') ?? '')?.[1];
    const all = JSON.parse(fx('openalex-institutions.json'));
    return json({ meta: { next_cursor: null }, results: all.results.filter((r: { country_code: string }) => r.country_code === cc) });
  }
  if (u.host === 'api.openalex.org' && u.pathname === '/authors') {
    const id = /last_known_institutions\.id:(\w+)/.exec(u.searchParams.get('filter') ?? '')?.[1];
    return json(id === 'I40120149' ? JSON.parse(fx('openalex-authors.json')) : { meta: { next_cursor: null }, results: [] });
  }
  if (u.host === 'api.data.gov') return json({ ...JSON.parse(fx('scorecard-schools.json')), metadata: { page: 0, total: 2, per_page: 50 } });
  if (u.host === 'data.gov.au') {
    return json({ result: { resources: [{ name: 'CRICOS Institutions.csv', format: 'CSV', url: 'https://fake.test/inst.csv' }, { name: 'CRICOS Courses.csv', format: 'CSV', url: 'https://fake.test/courses.csv' }] } });
  }
  if (url === 'https://fake.test/inst.csv') return new Response(fx('cricos-institutions.csv'));
  if (url === 'https://fake.test/courses.csv') return new Response(fx('cricos-courses.csv'));
  return new Response('not found', { status: 404 });
};

async function main() {
  const app = await NestFactory.createApplicationContext(TestModule, { logger: ['error'] });
  const prisma = app.get(PrismaService);
  const sync = app.get(DirectorySyncService);
  sync.http = new PoliteHttp({ minGapMs: 0, retries: 0 }, fakeFetch);

  console.log('OpenAlex institutions');
  const r1 = await sync.run('openalex-institutions', { countries: ['US', 'GB'] });
  check('run recorded as SUCCESS', r1.status === 'SUCCESS', r1);
  const stevens = await prisma.university.findUnique({ where: { id: 'univ_stevens' } });
  check('seed row Stevens linked by name+state, not duplicated', stevens?.openalexId === 'I111979921' && stevens.rorId === '02t274463' && stevens.source === 'seed', stevens);
  check('seed name and rank kept', stevens?.name === 'Stevens Institute of Technology' && !!stevens.csRank, stevens);
  const ox = await prisma.university.findUnique({ where: { openalexId: 'I40120149' } });
  check('Oxford created with provenance', ox?.source === 'openalex' && ox.country === 'United Kingdom' && ox.countryCode === 'GB' && ox.location === 'Oxford, England' && ox.hIndex === 1493, ox);

  console.log('OpenAlex researchers');
  const r2 = await sync.run('openalex-authors', { universityIds: [ox!.id] });
  const profs = await prisma.professor.findMany({ where: { universityId: ox!.id } });
  check('only the active, established researcher imported', profs.length === 1 && profs[0].name === 'Jane Q. Researcher', profs.map((p) => p.name));
  check('metrics and topics stored', profs[0]?.hIndex === 31 && profs[0].recentWorksCount === 24 && profs[0].researchAreas.includes('Federated Learning') && profs[0].acceptingStudents === false && profs[0].source === 'openalex', profs[0]);
  check('stats count skipped people', (r2.stats as Record<string, number>).inactiveOrJunior === 2, r2.stats);

  console.log('College Scorecard');
  await sync.run('scorecard', {});
  const sProg = await prisma.program.findUnique({ where: { externalId: 'scorecard:186867:1107:5' } });
  check("Stevens master's programme added to the seed university", sProg?.universityId === 'univ_stevens' && sProg.programName === "Master's in Computer Science" && sProg.cipCode === '1107', sProg);
  const st2 = await prisma.university.findUnique({ where: { id: 'univ_stevens' } });
  check('Stevens marked on the Scorecard register', st2?.registers.includes('SCORECARD') && (st2.registerRefs as Record<string, string>).SCORECARD === '186867', st2);
  const aamu = await prisma.university.findFirst({ where: { name: 'Alabama A & M University' }, include: { programs: true } });
  check('new US university created from Scorecard with 2 programmes', aamu?.source === 'scorecard' && aamu.programs.length === 2 && aamu.state === 'AL', aamu);

  console.log('CRICOS');
  await sync.run('cricos', {});
  const mq = await prisma.university.findFirst({ where: { name: 'Macquarie University' }, include: { programs: { orderBy: { externalId: 'asc' } } } });
  check('Macquarie created and on CRICOS', mq?.countryCode === 'AU' && mq.registers.includes('CRICOS'), mq);
  check('3 postgraduate courses with AUD tuition', mq?.programs.length === 3 && mq.programs[0].tuitionCurrency === 'AUD' && mq.programs[0].tuitionPerYear === 52000, mq?.programs);

  console.log('Idempotency');
  const before = await Promise.all([prisma.university.count(), prisma.program.count(), prisma.professor.count()]);
  await sync.run('openalex-institutions', { countries: ['US', 'GB'] });
  await sync.run('openalex-authors', { universityIds: [ox!.id] });
  await sync.run('scorecard', {});
  await sync.run('cricos', {});
  const after = await Promise.all([prisma.university.count(), prisma.program.count(), prisma.professor.count()]);
  check('second run adds nothing', JSON.stringify(before) === JSON.stringify(after), { before, after });

  console.log('Registers');
  const reg = await sync.run('register', { register: 'OFS', text: 'UKPRN,Provider name\n10007774,"University of Oxford, The"\n10000000,Nowhere College\n' });
  check('OfS list matched Oxford and reported the unknown name', (reg.stats as Record<string, unknown>).matched === 1 && JSON.stringify((reg.stats as Record<string, unknown>).unmatchedNames) === '["Nowhere College"]', reg.stats);
  const ox2 = await prisma.university.findUnique({ where: { id: ox!.id } });
  check('Oxford shows the OfS badge with its UKPRN', ox2?.registers.includes('OFS') && (ox2.registerRefs as Record<string, string>).OFS === '10007774', ox2);
  await sync.run('register', { register: 'OFS', text: 'UKPRN,Provider name\n10000000,Nowhere College\n' }).catch(() => null);
  const ox3 = await prisma.university.findUnique({ where: { id: ox!.id } });
  check('a newer list without Oxford removes the badge', !ox3?.registers.includes('OFS'), ox3?.registers);

  console.log('Failures are recorded');
  sync.http = new PoliteHttp({ minGapMs: 0, retries: 0 }, async () => new Response('denied', { status: 403 }));
  const failed = await sync.run('cricos', {}).then(() => null).catch((e: Error) => e);
  const last = await prisma.dataSyncRun.findFirst({ where: { source: 'cricos' }, orderBy: { startedAt: 'desc' } });
  check('HTTP error → run FAILED with the reason', !!failed && last?.status === 'FAILED' && /HTTP 403/.test(last.error ?? ''), last);

  console.log('Deadline reminders');
  const jobs = app.get(JobsService);
  const app1 = await prisma.application.findFirst({ where: { studentId: 'student_001' } });
  const in7 = new Date();
  in7.setHours(12, 0, 0, 0);
  in7.setDate(in7.getDate() + 7);
  await prisma.application.update({ where: { id: app1!.id }, data: { deadline: in7, status: 'PREPARING' } });
  const sch = await prisma.scholarship.findFirst();
  if (sch) {
    await prisma.scholarship.update({ where: { id: sch.id }, data: { deadline: in7 } });
    await prisma.scholarshipTrack.upsert({ where: { studentId_scholarshipId: { studentId: 'student_001', scholarshipId: sch.id } }, create: { studentId: 'student_001', scholarshipId: sch.id }, update: {} });
  }
  const r = await jobs.deadlineReminders();
  check('application + scholarship reminders sent', r.sent >= 2, r);
  const again = await jobs.deadlineReminders();
  check('re-running sends nothing twice', again.sent === 0, again);

  await app.close();
  console.log(`\npassed: ${pass}  failed: ${fail}`);
  process.exit(fail ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
