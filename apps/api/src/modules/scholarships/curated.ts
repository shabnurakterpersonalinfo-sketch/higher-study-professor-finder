/**
 * Starting list of official scholarships open to Bangladeshi applicants for
 * the four destinations. Staff keep it current from Admin → Scholarships;
 * rows are inserted once (by slug) and never overwritten from here.
 *
 * Dates marked verified were checked on the official pages on 2026-12-06.
 * The others carry a deadline note until staff confirm the next date.
 */
export interface CuratedScholarship {
  slug: string;
  name: string;
  provider: string;
  countries: string[];
  degreeLevels: string[];
  fundingType: 'FULL' | 'PARTIAL' | 'TUITION';
  coverage: string;
  eligibility: string;
  cycle?: string;
  deadline?: string;
  deadlineNote?: string;
  link: string;
  verified?: boolean;
}

export const CURATED_SCHOLARSHIPS: CuratedScholarship[] = [
  {
    slug: 'chevening',
    name: 'Chevening Scholarships',
    provider: 'UK Government (FCDO)',
    countries: ['United Kingdom'],
    degreeLevels: ['MS'],
    fundingType: 'FULL',
    coverage: 'Tuition, monthly stipend, return flights and arrival costs for a one-year UK master’s.',
    eligibility: 'Bangladeshi citizens with an undergraduate degree and at least two years of work experience; must return home for two years.',
    cycle: '2027-28',
    deadline: '2026-10-06',
    deadlineNote: 'The 2027-28 round closed on 6 October 2026. The next round usually opens in early August.',
    link: 'https://www.chevening.org/scholarships/',
    verified: true,
  },
  {
    slug: 'commonwealth-masters',
    name: 'Commonwealth Master’s Scholarships',
    provider: 'Commonwealth Scholarship Commission in the UK',
    countries: ['United Kingdom'],
    degreeLevels: ['MS'],
    fundingType: 'FULL',
    coverage: 'Tuition, flights, living allowance and other allowances for a one-year UK master’s.',
    eligibility: 'Citizens of eligible Commonwealth countries, nominated by the national nominating agency.',
    cycle: '2027-28',
    deadline: '2026-10-20',
    deadlineNote: 'The CSC deadline for 2027-28 was 20 October 2026; the national nomination deadline in Bangladesh is earlier.',
    link: 'https://cscuk.fcdo.gov.uk/scholarships/commonwealth-masters-scholarships/',
    verified: true,
  },
  {
    slug: 'commonwealth-shared',
    name: 'Commonwealth Shared Scholarships',
    provider: 'Commonwealth Scholarship Commission and UK universities',
    countries: ['United Kingdom'],
    degreeLevels: ['MS'],
    fundingType: 'FULL',
    coverage: 'Tuition, flights and living allowance for selected one-year master’s courses.',
    eligibility: 'Citizens of eligible low- and middle-income Commonwealth countries who could not otherwise afford UK study.',
    deadlineNote: 'Applications go through the participating UK universities, usually between October and December.',
    link: 'https://cscuk.fcdo.gov.uk/scholarships/commonwealth-shared-scholarships/',
  },
  {
    slug: 'gates-cambridge',
    name: 'Gates Cambridge Scholarship',
    provider: 'Gates Cambridge Trust',
    countries: ['United Kingdom'],
    degreeLevels: ['MS', 'PhD'],
    fundingType: 'FULL',
    coverage: 'Full cost of a postgraduate degree at the University of Cambridge, including maintenance and flights.',
    eligibility: 'Applicants from outside the UK applying for a full-time postgraduate course at Cambridge.',
    deadlineNote: 'Apply through the Cambridge course application by the course’s funding deadline (usually October to January).',
    link: 'https://www.gatescambridge.org/',
  },
  {
    slug: 'fulbright-foreign-student',
    name: 'Fulbright Foreign Student Program',
    provider: 'US Department of State, through the US Embassy in Dhaka',
    countries: ['United States'],
    degreeLevels: ['MS', 'PhD'],
    fundingType: 'FULL',
    coverage: 'Tuition, living stipend, airfare and health insurance for graduate study in the US.',
    eligibility: 'Bangladeshi graduates with strong academic records; selection by the US Embassy Dhaka.',
    cycle: '2027-28',
    deadline: '2026-07-11',
    deadlineNote: 'The 2027-28 round closed on 11 July 2026. Watch the US Embassy Dhaka announcement for the next round.',
    link: 'https://foreign.fulbrightonline.org/',
    verified: true,
  },
  {
    slug: 'aauw-international',
    name: 'AAUW International Fellowships',
    provider: 'American Association of University Women',
    countries: ['United States'],
    degreeLevels: ['MS', 'PhD'],
    fundingType: 'PARTIAL',
    coverage: 'A fellowship award towards full-time graduate study in the US.',
    eligibility: 'Women who are not US citizens or permanent residents, studying full time in the US.',
    deadlineNote: 'Applications usually open in August and close in mid-November.',
    link: 'https://www.aauw.org/resources/programs/fellowships-grants/current-opportunities/international/',
  },
  {
    slug: 'australia-awards',
    name: 'Australia Awards Scholarships',
    provider: 'Australian Government (DFAT)',
    countries: ['Australia'],
    degreeLevels: ['MS', 'PhD'],
    fundingType: 'FULL',
    coverage: 'Tuition, return airfare, establishment allowance, living expenses and health cover.',
    eligibility: 'Bangladeshi citizens meeting the Australia Awards Bangladesh criteria; must return home for two years.',
    cycle: '2027 intake',
    deadline: '2026-04-30',
    deadlineNote: 'The round for the 2027 intake closed on 30 April 2026. The next round usually opens in February.',
    link: 'https://www.dfat.gov.au/people-to-people/australia-awards',
    verified: true,
  },
  {
    slug: 'australia-rtp',
    name: 'Research Training Program (RTP) Scholarships',
    provider: 'Australian Government, awarded by each university',
    countries: ['Australia'],
    degreeLevels: ['PhD', 'MS'],
    fundingType: 'FULL',
    coverage: 'Tuition offset and, at most universities, a living stipend for research degrees.',
    eligibility: 'Domestic and international research-degree applicants; each university sets its own rounds.',
    deadlineNote: 'Each university runs its own rounds, often closing between August and October for the next year.',
    link: 'https://www.education.gov.au/research-block-grants/research-training-program',
  },
];
