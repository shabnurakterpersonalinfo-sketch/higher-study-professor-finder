-- HigherStudy — launch (Dec 2026): real-directory provenance, programme facts,
-- scholarships, document vault, writing drafts, recommendation requests,
-- application funding and notification preferences. Additive only.

-- ---------------------------------------------------------------- users
ALTER TABLE "User" ADD COLUMN "notificationPrefs" JSONB NOT NULL DEFAULT '{}';

-- ---------------------------------------------------------------- universities
ALTER TABLE "University"
  ADD COLUMN "city" TEXT,
  ADD COLUMN "countryCode" TEXT,
  ADD COLUMN "website" TEXT,
  ADD COLUMN "rorId" TEXT,
  ADD COLUMN "openalexId" TEXT,
  ADD COLUMN "registers" TEXT[] DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "registerRefs" JSONB,
  ADD COLUMN "worksCount" INTEGER,
  ADD COLUMN "citedByCount" INTEGER,
  ADD COLUMN "hIndex" INTEGER,
  ADD COLUMN "source" TEXT NOT NULL DEFAULT 'manual',
  ADD COLUMN "lastSyncedAt" TIMESTAMP(3);
CREATE UNIQUE INDEX "University_rorId_key" ON "University"("rorId");
CREATE UNIQUE INDEX "University_openalexId_key" ON "University"("openalexId");
CREATE INDEX "University_countryCode_idx" ON "University"("countryCode");
-- Existing rows came from the CSV seed or admins.
UPDATE "University" SET "source" = 'seed' WHERE "id" LIKE 'univ\_%';
UPDATE "University" SET "countryCode" = CASE "country"
  WHEN 'United States' THEN 'US' WHEN 'United Kingdom' THEN 'GB' WHEN 'Canada' THEN 'CA' WHEN 'Australia' THEN 'AU' ELSE NULL END
  WHERE "countryCode" IS NULL;

-- ---------------------------------------------------------------- programs
ALTER TABLE "Program"
  ADD COLUMN "externalId" TEXT,
  ADD COLUMN "source" TEXT NOT NULL DEFAULT 'manual',
  ADD COLUMN "field" TEXT,
  ADD COLUMN "cipCode" TEXT,
  ADD COLUMN "durationMonths" INTEGER,
  ADD COLUMN "tuitionPerYear" DOUBLE PRECISION,
  ADD COLUMN "tuitionCurrency" TEXT,
  ADD COLUMN "totalCourseCost" DOUBLE PRECISION,
  ADD COLUMN "studyMode" TEXT,
  ADD COLUMN "intakes" TEXT[] DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "lastSyncedAt" TIMESTAMP(3);
CREATE UNIQUE INDEX "Program_externalId_key" ON "Program"("externalId");
CREATE INDEX "Program_field_idx" ON "Program"("field");
CREATE INDEX IF NOT EXISTS "Program_field_trgm_idx" ON "Program" USING GIN ("field" gin_trgm_ops);

-- ---------------------------------------------------------------- professors
ALTER TABLE "Professor"
  ADD COLUMN "openalexId" TEXT,
  ADD COLUMN "orcid" TEXT,
  ADD COLUMN "worksCount" INTEGER,
  ADD COLUMN "i10Index" INTEGER,
  ADD COLUMN "recentWorksCount" INTEGER,
  ADD COLUMN "lastActiveYear" INTEGER,
  ADD COLUMN "source" TEXT NOT NULL DEFAULT 'manual',
  ADD COLUMN "lastSyncedAt" TIMESTAMP(3);
CREATE UNIQUE INDEX "Professor_openalexId_key" ON "Professor"("openalexId");
CREATE INDEX "Professor_hIndex_idx" ON "Professor"("hIndex");

-- ---------------------------------------------------------------- applications
ALTER TABLE "Application"
  ADD COLUMN "feeCurrency" TEXT,
  ADD COLUMN "tuitionPerYear" DOUBLE PRECISION,
  ADD COLUMN "tuitionCurrency" TEXT,
  ADD COLUMN "livingCostPerYear" DOUBLE PRECISION,
  ADD COLUMN "fundingType" TEXT,
  ADD COLUMN "fundingAmountPerYear" DOUBLE PRECISION,
  ADD COLUMN "fundingNotes" TEXT,
  ADD COLUMN "offerDeadline" TIMESTAMP(3);

-- ---------------------------------------------------------------- data sync runs
CREATE TABLE "DataSyncRun" (
  "id" TEXT NOT NULL,
  "source" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'RUNNING',
  "params" JSONB,
  "stats" JSONB,
  "error" TEXT,
  "triggeredById" TEXT,
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "finishedAt" TIMESTAMP(3),
  CONSTRAINT "DataSyncRun_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "DataSyncRun_source_startedAt_idx" ON "DataSyncRun"("source", "startedAt");
ALTER TABLE "DataSyncRun" ADD CONSTRAINT "DataSyncRun_triggeredById_fkey" FOREIGN KEY ("triggeredById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ---------------------------------------------------------------- scholarships
CREATE TABLE "Scholarship" (
  "id" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "provider" TEXT NOT NULL,
  "countries" TEXT[],
  "degreeLevels" TEXT[],
  "fundingType" TEXT NOT NULL,
  "coverage" TEXT NOT NULL,
  "eligibility" TEXT NOT NULL,
  "forBangladesh" BOOLEAN NOT NULL DEFAULT true,
  "cycle" TEXT,
  "opensOn" TIMESTAMP(3),
  "deadline" TIMESTAMP(3),
  "deadlineNote" TEXT,
  "link" TEXT NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "source" TEXT NOT NULL DEFAULT 'curated',
  "verifiedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Scholarship_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Scholarship_slug_key" ON "Scholarship"("slug");
CREATE INDEX "Scholarship_deadline_idx" ON "Scholarship"("deadline");

CREATE TABLE "ScholarshipProgram" (
  "scholarshipId" TEXT NOT NULL,
  "programId" TEXT NOT NULL,
  CONSTRAINT "ScholarshipProgram_pkey" PRIMARY KEY ("scholarshipId", "programId")
);
ALTER TABLE "ScholarshipProgram" ADD CONSTRAINT "ScholarshipProgram_scholarshipId_fkey" FOREIGN KEY ("scholarshipId") REFERENCES "Scholarship"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ScholarshipProgram" ADD CONSTRAINT "ScholarshipProgram_programId_fkey" FOREIGN KEY ("programId") REFERENCES "Program"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "ScholarshipTrack" (
  "id" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "scholarshipId" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'INTERESTED',
  "notes" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ScholarshipTrack_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ScholarshipTrack_studentId_scholarshipId_key" ON "ScholarshipTrack"("studentId", "scholarshipId");
ALTER TABLE "ScholarshipTrack" ADD CONSTRAINT "ScholarshipTrack_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "StudentProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ScholarshipTrack" ADD CONSTRAINT "ScholarshipTrack_scholarshipId_fkey" FOREIGN KEY ("scholarshipId") REFERENCES "Scholarship"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ---------------------------------------------------------------- document vault
CREATE TABLE "StudentDocument" (
  "id" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "fileName" TEXT NOT NULL,
  "mimeType" TEXT NOT NULL,
  "sizeBytes" INTEGER NOT NULL,
  "sha256" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "StudentDocument_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "StudentDocument_studentId_kind_idx" ON "StudentDocument"("studentId", "kind");
ALTER TABLE "StudentDocument" ADD CONSTRAINT "StudentDocument_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "StudentProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "DocumentBlob" (
  "documentId" TEXT NOT NULL,
  "data" BYTEA NOT NULL,
  CONSTRAINT "DocumentBlob_pkey" PRIMARY KEY ("documentId")
);
ALTER TABLE "DocumentBlob" ADD CONSTRAINT "DocumentBlob_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "StudentDocument"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ---------------------------------------------------------------- writing drafts
CREATE TABLE "WritingDraft" (
  "id" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "content" TEXT NOT NULL DEFAULT '',
  "programId" TEXT,
  "professorId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WritingDraft_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "WritingDraft_studentId_kind_idx" ON "WritingDraft"("studentId", "kind");
ALTER TABLE "WritingDraft" ADD CONSTRAINT "WritingDraft_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "StudentProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "DraftReview" (
  "id" TEXT NOT NULL,
  "draftId" TEXT NOT NULL,
  "engine" TEXT NOT NULL,
  "score" INTEGER,
  "feedback" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DraftReview_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "DraftReview_draftId_createdAt_idx" ON "DraftReview"("draftId", "createdAt");
ALTER TABLE "DraftReview" ADD CONSTRAINT "DraftReview_draftId_fkey" FOREIGN KEY ("draftId") REFERENCES "WritingDraft"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ---------------------------------------------------------------- recommendation requests
CREATE TABLE "RecommendationRequest" (
  "id" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "refereeName" TEXT NOT NULL,
  "refereeEmail" TEXT NOT NULL,
  "refereeTitle" TEXT,
  "relationship" TEXT,
  "message" TEXT,
  "applicationIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "submittedIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "dueDate" TIMESTAMP(3),
  "status" TEXT NOT NULL DEFAULT 'REQUESTED',
  "tokenHash" TEXT NOT NULL,
  "tokenExpiresAt" TIMESTAMP(3) NOT NULL,
  "refereeNote" TEXT,
  "lastEmailedAt" TIMESTAMP(3),
  "respondedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RecommendationRequest_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "RecommendationRequest_tokenHash_key" ON "RecommendationRequest"("tokenHash");
CREATE INDEX "RecommendationRequest_studentId_status_idx" ON "RecommendationRequest"("studentId", "status");
ALTER TABLE "RecommendationRequest" ADD CONSTRAINT "RecommendationRequest_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "StudentProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ---------------------------------------------------------------- name matching for imports
-- Institution names are matched across datasets after this normalisation
-- ("The University of Oxford" = "University of Oxford" = "university-of-oxford").
-- MUST match normInstitution() in src/sync/match.ts.
CREATE OR REPLACE FUNCTION hs_norm_institution(text)
  RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE
  SET search_path FROM CURRENT AS
$$ SELECT regexp_replace(regexp_replace(regexp_replace(lower(replace($1, '&', ' and ')), ',\s*the\s*$', ''), '^the\s+', ''), '[^a-z0-9]+', '', 'g') $$;
CREATE INDEX IF NOT EXISTS "University_name_norm_idx" ON "University" (hs_norm_institution("name"));
