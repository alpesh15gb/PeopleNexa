ALTER TABLE "FormalReviewState"
ADD COLUMN "goalSnapshot" JSONB,
ADD CONSTRAINT "FormalReviewState_goal_snapshot_array"
CHECK ("goalSnapshot" IS NULL OR jsonb_typeof("goalSnapshot") = 'array');
