CREATE TABLE "ReportWorkerHeartbeat" (
  "id" TEXT NOT NULL,
  "healthy" BOOLEAN NOT NULL,
  "checkedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "ReportWorkerHeartbeat_pkey" PRIMARY KEY ("id")
);
