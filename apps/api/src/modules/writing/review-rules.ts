/**
 * Rule-based writing checks. They run for every plan, instantly and offline,
 * and are the fallback when AI review is unavailable. Each issue says what
 * to change, not just what is wrong.
 */
export type DraftKind = 'SOP' | 'CV' | 'EMAIL';
export type Severity = 'high' | 'medium' | 'low';

export interface ReviewContext {
  programName?: string | null;
  universityName?: string | null;
  professorName?: string | null;
  professorAreas?: string[];
  interests?: string[];
}

export interface Review {
  score: number;
  summary: string;
  wordCount: number;
  strengths: string[];
  issues: { severity: Severity; text: string }[];
}

const CLICHES: [RegExp, string][] = [
  [/since (my )?childhood|from a (very )?young age|ever since i was (a )?(little|young|child)/i, '“since childhood”'],
  [/\bpassion(ate)? (for|about)\b/i, '“passion for”'],
  [/\b(always|have always) been fascinated\b/i, '“always been fascinated”'],
  [/\bdream (of|to|university|school)\b/i, '“dream”'],
  [/\bwould like to take this opportunity\b/i, '“take this opportunity”'],
  [/\bhard[- ]?working\b/i, '“hardworking”'],
];

const words = (t: string) => t.trim().split(/\s+/).filter(Boolean);
const paragraphs = (t: string) => t.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
const sentences = (t: string) => t.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter((s) => s.length > 1);
const mentions = (t: string, needle?: string | null) => !!needle && t.toLowerCase().includes(needle.toLowerCase());

export function reviewDraft(kind: DraftKind, text: string, ctx: ReviewContext = {}): Review {
  const issues: Review['issues'] = [];
  const strengths: string[] = [];
  const wc = words(text).length;
  const paras = paragraphs(text);
  const sents = sentences(text);
  const add = (severity: Severity, t: string) => issues.push({ severity, text: t });

  if (wc < 40) {
    return { score: 0, summary: 'There is not enough text to review yet.', wordCount: wc, strengths: [], issues: [{ severity: 'high', text: 'Write at least a few paragraphs, then run the check again.' }] };
  }

  const longSentences = sents.filter((s) => words(s).length > 40).length;
  if (longSentences) add('low', `${longSentences} sentence${longSentences > 1 ? 's are' : ' is'} over 40 words. Split them so each makes one point.`);
  const cliches = CLICHES.filter(([re]) => re.test(text)).map(([, label]) => label);
  if (cliches.length) add('medium', `Replace stock phrases (${cliches.join(', ')}) with a specific moment, project or result.`);
  else strengths.push('No stock phrases that admissions readers skip over.');
  if (/!/.test(text)) add('low', 'Remove exclamation marks; a formal tone reads as more confident.');

  if (kind === 'SOP') {
    if (wc < 500) add('high', `At ${wc} words it is short. Most programmes expect 800–1,000 words unless they set a limit.`);
    else if (wc > 1200) add('medium', `At ${wc} words it is long. Check the programme's limit; 1,000 words is a common ceiling.`);
    else strengths.push(`Length (${wc} words) suits most programmes.`);
    if (paras.length < 4) add('medium', 'Use 4–6 paragraphs: motivation, academic background, research or work experience, why this programme, goals.');
    const iStarts = sents.filter((s) => /^I\b/.test(s)).length;
    if (sents.length >= 8 && iStarts / sents.length > 0.4) add('low', `${Math.round((iStarts / sents.length) * 100)}% of sentences start with “I”. Vary openings by leading with the work or result.`);
    if (!/\d/.test(text)) add('medium', 'Add concrete evidence: grades, project sizes, results or dates. Numbers make claims believable.');
    else strengths.push('Uses concrete numbers as evidence.');
    if (ctx.universityName && !mentions(text, ctx.universityName)) add('high', `Name ${ctx.universityName} and say why its programme fits you; generic statements are easy to spot.`);
    else if (ctx.universityName) strengths.push(`Names ${ctx.universityName} directly.`);
    if (ctx.programName && !mentions(text, ctx.programName.replace(/^(Master's in|PhD in)\s+/i, ''))) add('medium', `Mention the programme (${ctx.programName}) and one course, lab or faculty member that draws you to it.`);
    const hit = (ctx.interests ?? []).filter((i) => mentions(text, i));
    if (ctx.interests?.length && !hit.length) add('medium', `Your profile lists ${ctx.interests.slice(0, 3).join(', ')}, but the statement doesn't mention them.`);
    if (!/\b(goal|career|after (graduat|complet)|long[- ]term|plan to|aim to)\w*/i.test(paras[paras.length - 1] ?? '')) add('medium', 'End with your goals after the degree and how this programme gets you there.');
  }

  if (kind === 'CV') {
    const sections: [RegExp, string][] = [
      [/\beducation\b/i, 'Education'],
      [/\b(experience|employment|research)\b/i, 'Experience or Research'],
      [/\b(skills|technical skills)\b/i, 'Skills'],
    ];
    const missing = sections.filter(([re]) => !re.test(text)).map(([, n]) => n);
    if (missing.length) add('high', `Add these sections: ${missing.join(', ')}.`);
    else strengths.push('Has the core sections admissions committees look for.');
    if (!/\b(publications?|papers?|conference)\b/i.test(text)) add('low', 'If you have publications, posters or theses, list them in their own section.');
    if (!/(19|20)\d{2}/.test(text)) add('high', 'Add dates (month and year) to every degree and role.');
    if (/references available upon request/i.test(text)) add('low', 'Remove “References available upon request”; it is assumed.');
    if (wc > 1100) add('medium', `At ${wc} words it may run past two pages. Keep the most relevant items.`);
    if (!/\b(cgpa|gpa)\b/i.test(text)) add('medium', 'Show your CGPA and scale (for example 3.72/4.00) under Education.');
  }

  if (kind === 'EMAIL') {
    if (wc > 280) add('high', `At ${wc} words it is long for a first email. Aim for 150–250 words; professors skim.`);
    else if (wc < 90) add('medium', 'It is very short. Add one line on your background and one on why their work fits.');
    else strengths.push(`Length (${wc} words) suits a first email.`);
    if (/dear sir|dear madam|to whom it may concern/i.test(text)) add('high', 'Address the professor by name (Dear Professor …).');
    if (ctx.professorName && !mentions(text, ctx.professorName.split(' ').slice(-1)[0])) add('high', `Use Professor ${ctx.professorName.split(' ').slice(-1)[0]}'s name in the greeting.`);
    const areaHit = (ctx.professorAreas ?? []).some((a) => mentions(text, a));
    if (ctx.professorAreas?.length && !areaHit) add('high', `Refer to their research (for example ${ctx.professorAreas.slice(0, 2).join(' or ')}) and a recent paper.`);
    else if (areaHit) strengths.push('Refers to the professor’s research.');
    if (!/\b(cv|resume|résumé|attached)\b/i.test(text)) add('medium', 'Say that your CV is attached.');
    if (!/\b(opening|position|funding|vacanc|accepting|supervis)\w*/i.test(text)) add('medium', 'Ask one clear question, such as whether they are taking students for the next intake.');
  }

  const penalty = issues.reduce((s, i) => s + (i.severity === 'high' ? 15 : i.severity === 'medium' ? 8 : 3), 0);
  const score = Math.max(5, Math.min(100, 100 - penalty));
  const high = issues.filter((i) => i.severity === 'high').length;
  const summary = !issues.length
    ? 'Strong draft. Read it aloud once more and ask someone you trust to proofread it.'
    : high
      ? `Fix the ${high} high-priority point${high > 1 ? 's' : ''} first; they are what readers notice most.`
      : 'Solid base. The suggestions below will make it more specific and easier to read.';
  return { score, summary, wordCount: wc, strengths, issues };
}
