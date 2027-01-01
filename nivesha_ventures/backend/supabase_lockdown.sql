-- Nivesha Ventures: lock down Supabase's auto-generated REST API (PostgREST).
-- Run in Supabase Dashboard -> SQL Editor AFTER the backend has created the tables.
--
-- Why: Supabase exposes every table in the public schema through its REST API.
-- Anyone holding the publishable (anon) key could read or write these tables directly,
-- bypassing all FastAPI role checks, consent rules and redaction.
-- The FastAPI backend connects as the table owner (postgres) via DATABASE_URL,
-- so it is not affected by RLS and keeps working normally.

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'users','ventures','investor_mandates','match_cases','appointment_requests',
    'connections','messages','founder_profiles','investor_profiles','onboarding_questions',
    'correction_requests','enquiries','alembic_version'
  ] LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      -- Turn on row level security with no policies: anon/authenticated get zero rows.
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
      -- Belt and braces: remove direct table privileges from the API roles.
      EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
    END IF;
  END LOOP;
END $$;

-- Check: every table should show rls_enabled = true.
SELECT c.relname AS table_name, c.relrowsecurity AS rls_enabled
FROM pg_class c
WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'
ORDER BY 1;
