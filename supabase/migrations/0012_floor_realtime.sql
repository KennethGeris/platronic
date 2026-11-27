-- Platoric — Phase 6 realtime for the live floor
--
-- Idempotently publish the two tables the floor view listens to. This migration
-- changes no data and no policies: RLS from 0011 remains the authorisation
-- boundary, and Postgres only streams rows that the authenticated client may
-- SELECT. Uses the same pg_publication_tables guard as 0006 so re-running is
-- safe when Supabase already created the publication or added a table.
--
-- FULL replica identity gives UPDATE/DELETE payloads the old row values (for
-- example a session moving to another table or a split being voided).

DO $$
DECLARE
  target_table text;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime'
  ) THEN
    CREATE PUBLICATION supabase_realtime;
  END IF;

  FOREACH target_table IN ARRAY ARRAY['table_sessions', 'bill_splits'] LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = target_table
    ) THEN
      EXECUTE format(
        'ALTER PUBLICATION supabase_realtime ADD TABLE public.%I',
        target_table
      );
    END IF;
  END LOOP;
END
$$;

DO $do$
DECLARE
  v_table text;
BEGIN
  FOREACH v_table IN ARRAY ARRAY['table_sessions', 'bill_splits'] LOOP
    IF EXISTS (
      SELECT 1
      FROM pg_class c
      WHERE c.oid = to_regclass(format('public.%I', v_table))
        AND c.relreplident <> 'f'
    ) THEN
      EXECUTE format('ALTER TABLE public.%I REPLICA IDENTITY FULL', v_table);
    END IF;
  END LOOP;
END
$do$;

-- Rollback (manual, in a maintenance window):
--   ALTER PUBLICATION supabase_realtime DROP TABLE public.table_sessions;
--   ALTER PUBLICATION supabase_realtime DROP TABLE public.bill_splits;
--   ALTER TABLE public.table_sessions REPLICA IDENTITY DEFAULT;
--   ALTER TABLE public.bill_splits REPLICA IDENTITY DEFAULT;
