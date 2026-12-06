import { readFileSync } from 'fs';
import { join } from 'path';
import { normInstitution, displayLocation, normalizeUrl } from './match';
import {
  htmlTableToCsv,
  parseCricosCourses,
  parseCricosInstitutions,
  parseOpenAlexAuthor,
  parseOpenAlexInstitution,
  parseRegister,
  parseScorecardSchool,
} from './parsers';

// Fixtures are trimmed copies of real responses fetched on 2026-12-06.
const fx = (f: string) => readFileSync(join(__dirname, '__fixtures__', f), 'utf8');

describe('match helpers', () => {
  it('normalises institution names across datasets', () => {
    expect(normInstitution('The University of Oxford')).toBe(normInstitution('University of Oxford'));
    expect(normInstitution('Texas A&M University')).toBe(normInstitution('Texas A and M University'));
    expect(normInstitution('Stevens Institute of Technology')).toBe('stevensinstituteoftechnology');
  });
  it('formats locations and urls', () => {
    expect(displayLocation('US', 'Hoboken', 'New Jersey')).toBe('Hoboken, NJ');
    expect(displayLocation('GB', 'Oxford', 'England')).toBe('Oxford, England');
    expect(normalizeUrl('www.aamu.edu/')).toBe('https://www.aamu.edu');
  });
});

describe('OpenAlex', () => {
  const inst = JSON.parse(fx('openalex-institutions.json')).results;
  const authors = JSON.parse(fx('openalex-authors.json')).results;

  it('maps institutions with ids, metrics and location', () => {
    const ox = parseOpenAlexInstitution(inst[0])!;
    expect(ox).toMatchObject({ openalexId: 'I40120149', rorId: '052gg0110', name: 'University of Oxford', countryCode: 'GB', country: 'United Kingdom', location: 'Oxford, England', website: 'https://www.ox.ac.uk', hIndex: 1493 });
    expect(parseOpenAlexInstitution(inst[1])).toMatchObject({ state: 'NJ', location: 'Hoboken, NJ' });
  });

  it('skips institutions outside the four countries', () => {
    expect(parseOpenAlexInstitution({ ...inst[0], country_code: 'DE', geo: { country_code: 'DE' } })).toBeNull();
  });

  it('keeps recently active researchers and drops inactive or junior ones', () => {
    const f = { year: 2026, minRecentWorks: 2, minHIndex: 8 };
    expect(parseOpenAlexAuthor(authors[0], f)).toBeNull(); // last works in 2018
    const jane = parseOpenAlexAuthor(authors[1], f)!;
    expect(jane).toMatchObject({ openalexId: 'A5000000001', orcid: null, hIndex: 31, recentWorksCount: 24, lastActiveYear: 2026, department: 'Computer Science' });
    expect(jane.researchAreas).toEqual(expect.arrayContaining(['Machine Learning in Healthcare', 'Federated Learning', 'Artificial Intelligence']));
    expect(parseOpenAlexAuthor(authors[2], f)).toBeNull(); // h-index 4 < 8
    expect(parseOpenAlexAuthor(authors[2], { year: 2026, minRecentWorks: 2 })).toMatchObject({ orcid: '0000-0001-0000-0002' });
  });
});

describe('College Scorecard', () => {
  const schools = JSON.parse(fx('scorecard-schools.json')).results;
  it("keeps master's and doctoral programmes only, in either response shape", () => {
    const a = parseScorecardSchool(schools[0])!;
    expect(a).toMatchObject({ unitId: '100654', name: 'Alabama A & M University', state: 'AL', website: 'https://www.aamu.edu' });
    expect(a.programs.map((p) => [p.programName, p.degreeLevel, p.externalId])).toEqual([
      ["Master's in Food Science and Technology", 'MS', 'scorecard:100654:0110:5'],
      ['PhD in Food Science and Technology', 'PhD', 'scorecard:100654:0110:6'],
    ]);
    expect(parseScorecardSchool(schools[1])!.programs).toHaveLength(1);
  });
});

describe('CRICOS', () => {
  it('reads institutions and strips the campus suffix', () => {
    const rows = parseCricosInstitutions(fx('cricos-institutions.csv'));
    expect(rows.find((r) => r.providerCode === '00002J')).toMatchObject({ name: 'Macquarie University', website: 'https://www.mq.edu.au', state: 'NSW', type: 'Government' });
  });
  it('keeps postgraduate degrees with per-year tuition', () => {
    const rows = parseCricosCourses(fx('cricos-courses.csv'));
    expect(rows).toHaveLength(3); // the two certificate courses are skipped
    expect(rows[0]).toMatchObject({ externalId: 'cricos:001396M', providerCode: '00002J', programName: 'Master of Clinical Psychology', degreeLevel: 'MS', studyMode: 'Coursework', field: 'Behavioural Science', durationMonths: 24, tuitionPerYear: 52000, totalCourseCost: 104746 });
    expect(rows[1]).toMatchObject({ degreeLevel: 'PhD', studyMode: 'Research', durationMonths: 36 });
  });
  it('fails loudly when the columns change', () => {
    expect(() => parseCricosCourses('a,b\n1,2\n')).toThrow(/missing column/);
  });
});

describe('registers', () => {
  it('reads a CSV export with a provider-name column', () => {
    const rows = parseRegister('UKPRN,Provider name,Trading name\n10007774,The University of Oxford,Oxford\n10007783,"University of Bristol, The",\n');
    expect(rows).toEqual([
      { name: 'The University of Oxford', ref: '10007774' },
      { name: 'University of Bristol, The', ref: '10007783' },
    ]);
  });
  it('reads a pasted HTML table', () => {
    const html = '<table><tr><th>DLI number</th><th>Name of institution</th><th>City</th></tr><tr><td>O19395677305</td><td>University of Toronto</td><td>Toronto</td></tr></table>';
    expect(htmlTableToCsv(html)).toBe('DLI number,Name of institution,City\nO19395677305,University of Toronto,Toronto');
    expect(parseRegister(html)).toEqual([{ name: 'University of Toronto', ref: 'O19395677305' }]);
  });
});
