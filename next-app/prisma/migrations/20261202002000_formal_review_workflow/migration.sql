ALTER TABLE "TalentReviewCycle"
ADD COLUMN "periodStart" DATE,
ADD COLUMN "periodEnd" DATE,
ADD CONSTRAINT "TalentReviewCycle_period_order"
CHECK (
  ("periodStart" IS NULL AND "periodEnd" IS NULL)
  OR ("periodStart" IS NOT NULL AND "periodEnd" IS NOT NULL
      AND "periodStart" <= "periodEnd" AND "periodEnd" <= "dueDate")
);

CREATE TABLE "FormalReviewState" (
  "tenantId" UUID NOT NULL,
  "reviewId" UUID NOT NULL,
  "publishedAt" TIMESTAMPTZ(3),
  "publishedBy" UUID,
  "acknowledgedAt" TIMESTAMPTZ(3),
  "cancelledAt" TIMESTAMPTZ(3),
  "cancellationReason" TEXT,
  CONSTRAINT "FormalReviewState_pkey" PRIMARY KEY ("tenantId", "reviewId"),
  CONSTRAINT "FormalReviewState_tenantId_reviewId_fkey"
    FOREIGN KEY ("tenantId", "reviewId") REFERENCES "TalentReview" ("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "FormalReviewState_valid_outcome"
    CHECK (("publishedAt" IS NULL OR "cancelledAt" IS NULL)
      AND ("acknowledgedAt" IS NULL OR "publishedAt" IS NOT NULL)
      AND (("cancelledAt" IS NULL) = ("cancellationReason" IS NULL)))
);

CREATE TABLE "FormalReviewReassignment" (
  "id" UUID NOT NULL,
  "tenantId" UUID NOT NULL,
  "reviewId" UUID NOT NULL,
  "actorId" UUID NOT NULL,
  "previousManagerId" UUID,
  "newManagerId" UUID NOT NULL,
  "reason" TEXT NOT NULL,
  "supersededDraft" JSONB,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FormalReviewReassignment_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FormalReviewReassignment_tenantId_reviewId_fkey"
    FOREIGN KEY ("tenantId", "reviewId") REFERENCES "FormalReviewState" ("tenantId", "reviewId") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "FormalReviewReassignment_tenantId_reviewId_createdAt_idx"
ON "FormalReviewReassignment" ("tenantId", "reviewId", "createdAt");

INSERT INTO "FormalReviewState" ("tenantId", "reviewId", "publishedAt")
SELECT review."tenantId", review."id", review."completedAt"
FROM "TalentReview" AS review
JOIN "TalentReviewCycle" AS cycle
  ON cycle."tenantId" = review."tenantId" AND cycle."id" = review."cycleId"
WHERE cycle."kind" = 'PERFORMANCE' AND review."completedAt" IS NOT NULL;
