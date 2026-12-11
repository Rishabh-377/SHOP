BEGIN;
ALTER TABLE "staff_challenges" ADD COLUMN "origin_session_id" TEXT
  REFERENCES "staff_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE INDEX "staff_challenges_origin_session_id_idx" ON "staff_challenges"("origin_session_id");

-- An earlier ENROLL challenge has no evidence of its originating flow.
DELETE FROM "staff_challenges" WHERE "purpose" = 'ENROLL';
COMMIT;
