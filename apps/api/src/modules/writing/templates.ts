/**
 * Starting points for drafts when AI is not available on the student's plan.
 * They are scaffolds with the student's own details filled in, not finished text.
 */
export interface TemplateInput {
  studentName: string;
  degree?: string | null;
  major?: string | null;
  institution?: string | null;
  cgpa?: number | null;
  cgpaScale?: number | null;
  interests: string[];
  targetDegree?: string | null;
  intake?: string | null;
  programName?: string | null;
  universityName?: string | null;
  professorName?: string | null;
  professorAreas?: string[];
}

const list = (xs: string[]) => (xs.length <= 1 ? xs[0] ?? '' : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

export function emailTemplate(t: TemplateInput) {
  const last = (t.professorName ?? 'Professor').split(' ').slice(-1)[0];
  const areas = list((t.professorAreas ?? []).slice(0, 2)) || '[their research area]';
  const mine = list(t.interests.slice(0, 2)) || '[your research interest]';
  const deg = t.targetDegree === 'PhD' ? 'PhD' : t.targetDegree === 'MS' ? "master's" : 'graduate';
  return {
    title: `Prospective ${deg} student: ${mine}`,
    content: `Dear Professor ${last},

I am ${t.studentName}, a ${t.major ?? '[major]'} graduate of ${t.institution ?? '[university]'}${t.cgpa ? ` (CGPA ${t.cgpa}/${t.cgpaScale ?? 4})` : ''}. I am applying for ${deg} study${t.intake ? ` for ${t.intake}` : ''}${t.universityName ? ` at ${t.universityName}` : ''}, and your work on ${areas} is closely related to my interest in ${mine}.

[One or two sentences on a specific paper of theirs you read and what interested you.]

[One or two sentences on your most relevant project or thesis, with a concrete result.]

Are you planning to take new students for the coming intake? I have attached my CV and would be glad to share more about my work.

Thank you for your time.

Kind regards,
${t.studentName}`,
  };
}

export function sopTemplate(t: TemplateInput) {
  const where = t.universityName ?? '[University]';
  const prog = t.programName ?? '[Programme]';
  return {
    title: `Statement of purpose: ${prog}${t.universityName ? `, ${t.universityName}` : ''}`,
    content: `[Opening: a specific problem or moment that led you to ${list(t.interests.slice(0, 2)) || 'your field'}. Two to three sentences, no “since childhood”.]

[Academic background: ${t.major ?? 'your major'} at ${t.institution ?? 'your university'}${t.cgpa ? `, CGPA ${t.cgpa}/${t.cgpaScale ?? 4}` : ''}. Name the two or three courses or a thesis that prepared you, and what you achieved.]

[Research or work experience: one project in detail. What was the question, what did you do, what was the result (numbers), and what did you learn?]

[Why ${prog} at ${where}: courses, labs or faculty members by name, and how they match your interests.]

[Goals: what you will do after the degree and how this programme gets you there. Close with one confident sentence.]`,
  };
}

export function cvTemplate(t: TemplateInput) {
  return {
    title: `Academic CV: ${t.studentName}`,
    content: `${t.studentName}
[Email] · [Phone] · [LinkedIn or website]

EDUCATION
${t.degree ?? 'BSc'} in ${t.major ?? '[Major]'}, ${t.institution ?? '[University]'}, [Start year]–[End year]
CGPA: ${t.cgpa ?? '[x.xx]'}/${t.cgpaScale ?? 4}
Thesis: [Title], supervised by [Name]

RESEARCH EXPERIENCE
[Role], [Lab or organisation], [Month Year]–[Month Year]
- [What you did, with a measurable result]

WORK EXPERIENCE
[Role], [Company], [Month Year]–[Month Year]
- [Achievement with a number]

PUBLICATIONS
[Authors] ([Year]). [Title]. [Venue].

SKILLS
[Programming languages, tools, lab methods]

TEST SCORES
[GRE / IELTS / TOEFL with dates]`,
  };
}
