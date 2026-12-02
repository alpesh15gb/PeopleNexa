-- Timesheet entries record the working window (e.g. 09:00 to 18:00) and an unpaid break.
ALTER TABLE "TimeEntry" ADD COLUMN "startTime" VARCHAR(5),
ADD COLUMN "endTime" VARCHAR(5),
ADD COLUMN "breakMinutes" INTEGER NOT NULL DEFAULT 0;
