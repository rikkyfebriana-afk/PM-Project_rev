-- Preserve the original target and audit history when removing it from active views.
ALTER TABLE "DailyTarget" ADD COLUMN "deletedAt" TIMESTAMP(3);
