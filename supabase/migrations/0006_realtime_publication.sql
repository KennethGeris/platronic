-- Platoric — realtime Kitchen Display System
--
-- Idempotently publish the tables the KDS listens to. This migration changes
-- no data and no policies: RLS remains the authorisation boundary, and
-- Postgres only streams rows that the authenticated client may SELECT.
--
-- `pg_publication_tables` is checked per table because Supabase may already
-- have created the publication (or some of these tables may already be in it).

DO $$
DECLARE
  target_table text;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime'
  ) THEN
    CREATE PUBLICATION supabase_realtime;
  END IF;

  FOREACH target_table IN ARRAY ARRAY['orders', 'order_items', 'dining_tables'] LOOP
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
