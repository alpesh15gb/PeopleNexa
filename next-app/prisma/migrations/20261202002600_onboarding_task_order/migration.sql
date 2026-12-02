-- Keep checklist tasks in the order they were written in the template.
ALTER TABLE "OnboardingTask" ADD COLUMN "position" INTEGER NOT NULL DEFAULT 0;
