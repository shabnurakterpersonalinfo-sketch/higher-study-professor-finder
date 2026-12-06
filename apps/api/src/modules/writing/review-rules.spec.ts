import { reviewDraft } from './review-rules';
import { emailTemplate, sopTemplate } from './templates';

const para = (n: number, s: string) => Array.from({ length: n }, () => s).join(' ');

describe('reviewDraft', () => {
  it('asks for more text when the draft is nearly empty', () => {
    expect(reviewDraft('SOP', 'Hello there').score).toBe(0);
  });

  it('flags a short, generic SOP', () => {
    const text = `Since childhood I have had a passion for computers. ${para(10, 'I want to study more.')}`;
    const r = reviewDraft('SOP', text, { universityName: 'University of Toronto', interests: ['Machine Learning'] });
    const t = r.issues.map((i) => i.text).join(' | ');
    expect(t).toMatch(/short/);
    expect(t).toMatch(/stock phrases/);
    expect(t).toMatch(/University of Toronto/);
    expect(t).toMatch(/Machine Learning/);
    expect(r.score).toBeLessThan(60);
  });

  it('credits a specific, well-structured SOP', () => {
    const p = (x: string) => `${x} ${para(28, 'The work on machine learning at University of Toronto produced a 12 percent gain in accuracy across 3 datasets.')}`;
    const text = [p('Opening.'), p('Background.'), p('Research.'), p('Fit.'), 'After graduation my goal is to lead applied research. ' + para(20, 'I plan to build tools.')].join('\n\n');
    const r = reviewDraft('SOP', text, { universityName: 'University of Toronto', interests: ['Machine Learning'] });
    expect(r.strengths.join(' ')).toMatch(/Names University of Toronto/);
    expect(r.issues.filter((i) => i.severity === 'high')).toHaveLength(0);
  });

  it('checks a professor email for name, research and a clear ask', () => {
    const r = reviewDraft('EMAIL', `Dear Sir, ${para(12, 'I am interested in your lab and want to join.')}`, { professorName: 'Jane Smith', professorAreas: ['Federated Learning'] });
    const t = r.issues.map((i) => i.text).join(' | ');
    expect(t).toMatch(/by name/);
    expect(t).toMatch(/Federated Learning/);
    expect(t).toMatch(/CV is attached/);
  });

  it('checks a CV for sections and dates', () => {
    const r = reviewDraft('CV', para(20, 'Worked on many interesting things with good teams.'));
    expect(r.issues.map((i) => i.text).join(' ')).toMatch(/Add these sections: Education/);
  });
});

describe('templates', () => {
  it('fills the email with the student and professor details', () => {
    const e = emailTemplate({ studentName: 'Ahmed Rahman', major: 'CSE', institution: 'BUET', cgpa: 3.8, interests: ['NLP'], targetDegree: 'PhD', professorName: 'Jane Q. Smith', professorAreas: ['Speech Recognition'] });
    expect(e.content).toMatch(/^Dear Professor Smith,/);
    expect(e.content).toContain('CGPA 3.8/4');
    expect(e.content).toContain('Speech Recognition');
    expect(e.title).toContain('PhD');
  });
  it('names the programme in the SOP scaffold', () => {
    expect(sopTemplate({ studentName: 'A', interests: [], programName: 'MSc Data Science', universityName: 'UCL' }).content).toContain('Why MSc Data Science at UCL');
  });
});
