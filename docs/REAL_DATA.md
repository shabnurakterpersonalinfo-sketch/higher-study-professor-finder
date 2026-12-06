# Real directory data

HigherStudy fills its directory from open and official sources. Every row records where it came
from (`source`, external ids, `lastSyncedAt`), imports match existing rows before creating new
ones, and nothing an admin or the CSV seed wrote is overwritten: imports only add ids, metrics,
register badges and missing facts.

| Data | Countries | Source | Licence | Importer |
| --- | --- | --- | --- | --- |
| Universities (name, ROR id, website, research output) | US, UK, CA, AU | [OpenAlex](https://openalex.org) institutions (ROR-based) | CC0 | `openalex-institutions` |
| Researchers (h-index, citations, papers in the last 3 years, ORCID, topics) | US, UK, CA, AU | OpenAlex authors | CC0 | `openalex-authors` |
| Master's and doctoral programmes, by CIP field | US | [College Scorecard](https://collegescorecard.ed.gov/data/) API | Public domain | `scorecard` |
| Postgraduate courses with duration and AUD tuition | AU | [CRICOS](https://data.gov.au/data/dataset/cricos) CSVs on data.gov.au | Creative Commons Attribution | `cricos` |
| Register badge: OfS (England) | UK | OfS Register, uploaded by an admin | Open Government Licence | `register` (OFS) |
| Register badge: Designated Learning Institutions | CA | IRCC DLI list, uploaded by an admin | Crown copyright | `register` (DLI) |
| Scholarships | all | Official pages, curated by staff (Admin → Scholarships) | Facts with links | — |
| UK and Canadian programme details | UK, CA | Admin CSV import or university partners | — | CSV import |

There is no open dataset of UK or Canadian postgraduate programmes; add them through
Admin → CSV import, or license a feed.

## Setup (worker service)

```
OPENALEX_API_KEY=...      # free, own $1/day budget: https://openalex.org/settings/api
OPENALEX_MAILTO=you@yourdomain    # optional, identifies your traffic
SCORECARD_API_KEY=...     # free: https://api.data.gov/signup  (DEMO_KEY is used if unset: 30 calls/hour)
SYNC_MIN_INSTITUTION_WORKS=1000   # research-active filter for universities (default 1000 papers)
SYNC_MAX_AUTHORS_PER_INSTITUTION=150
DATA_SYNC_SCHEDULE=on     # "off" disables the monthly refresh (1st of the month, 02:00 Dhaka)
FX_RATES_BDT={"USD":122,"GBP":155,"CAD":89,"AUD":80}   # approximate, for taka comparisons (api + worker)
```

The API needs the same Redis as the worker (it queues the runs). For a single-process
deployment set `DATA_SYNC_INLINE=1` on the API instead and the run happens there.

## First import

Admin → **Data sources**, then press **Run now** in this order (each run is recorded with its
counts and any error):

1. **Universities (OpenAlex + ROR)**: about 1,000–1,500 research-active universities. Seed rows
   with the same name are linked, not duplicated. Minutes.
2. **US programmes (College Scorecard)**: ~2,000 graduate-degree institutions; marks each as on the
   US register. With a real key, about 10 minutes.
3. **Australian courses (CRICOS)**: master's and doctoral courses with fees. A few minutes.
4. **Researchers (OpenAlex)**: up to 150 active researchers per university (h-index ≥ 8, at least
   2 papers in the last 3 years). The longest run: allow an hour or two for the full list.
5. **Registers**: upload the OfS register (save as CSV) and the DLI list (save the web page as
   .html, or copy the table into a CSV). Names that didn't match are listed on the run so you can
   fix spellings or add those universities.

Then open **Possible duplicate universities** on the same page and merge the pairs (for example a
seed row "Temple" and an imported "Temple University"). Merging moves programmes, professors and
students' bookmarks to the row you keep.

## From the command line

Every run can also be started from a shell on the worker:

```bash
node -e "require('./dist/sync/queue').dataSyncQueue().add('run',{runId:null,source:'cricos',params:{},triggeredById:null}).then(()=>process.exit())"
```

(Admin → Data sources is simpler; it records who started the run.)

## How matching works

1. External id: OpenAlex id, ROR id, or the register's own id (Scorecard UNITID, CRICOS provider
   code, UKPRN, DLI number).
2. Otherwise the normalised name within the same country (and US state when known):
   `hs_norm_institution()` in SQL and `normInstitution()` in `src/sync/match.ts` ignore case,
   punctuation, a leading "The", a trailing ", The" and "&" vs "and".
3. Programmes match on `externalId` (`scorecard:<unitid>:<cip>:<level>`, `cricos:<course code>`).
   An existing seed programme of the same level whose name contains the field is enriched
   instead of getting a twin.
4. Researchers match on OpenAlex id, then on the same name at the same university.

Imported researchers are labelled "Researcher" (no "Prof.") and "Ask them" for taking students,
because OpenAlex doesn't publish titles or openings. An admin can set the rank and openings.

## Attribution

Keep the footer line on the landing page and programme explorer: OpenAlex (CC0), ROR (CC0),
U.S. Department of Education College Scorecard, CRICOS © Commonwealth of Australia (CC BY).

## Tests

`src/sync/parsers.spec.ts` pins every format against trimmed real responses fetched on
2026-12-06 (`src/sync/__fixtures__`). `test/sync-integration.ts` runs the importers against a
seeded Postgres with those samples in place of the network.
