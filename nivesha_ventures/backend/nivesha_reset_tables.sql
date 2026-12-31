-- ====================================================================
-- WARNING: DESTRUCTIVE SCRIPT — LOCAL OR EXPLICITLY AGREED USE ONLY
-- NEVER run this against the live shared Supabase database or production.
-- NIVESHA VENTURES: RESET (drop all Nivesha tables and status types)
-- This permanently deletes every row in all 12 tables.
-- After running on an agreed local/empty DB, run nivesha_create_tables.sql.
-- ====================================================================

BEGIN;

DROP TABLE IF EXISTS
  correction_requests,
  enquiries,
  messages,
  appointment_requests,
  match_cases,
  connections,
  investor_mandates,
  investor_profiles,
  founder_profiles,
  ventures,
  onboarding_questions,
  users
CASCADE;

DROP TYPE IF EXISTS
  userrole,
  connectionstatus,
  verificationstatus,
  matchoutcome,
  reviewstage,
  appointmentstatus
CASCADE;

COMMIT;

-- Check: should return 0 rows.
SELECT table_name FROM information_schema.tables
WHERE table_schema = 'public'
  AND table_name IN ('users','ventures','investor_mandates','match_cases','appointment_requests',
                     'connections','messages','founder_profiles','investor_profiles','onboarding_questions',
                     'correction_requests','enquiries');
