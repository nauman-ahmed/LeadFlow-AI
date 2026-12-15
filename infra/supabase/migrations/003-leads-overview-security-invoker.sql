-- =============================================================================
-- Migration 003
-- Make leads_overview obey row level security on the tables it reads.
--
-- Why: a view runs with its owner's rights by default. security_invoker makes
-- it run with the caller's rights instead, like the leads table itself.
--
-- The app is not affected: it uses a server-side key that bypasses row level
-- security. Needs PostgreSQL 15+ (Supabase).
--
-- Apply: paste into Supabase SQL editor and run once.
-- Idempotent: safe to re-run.
-- =============================================================================

alter view leads_overview set (security_invoker = true);
