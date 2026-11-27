-- Removes only the rows created by p3-seed.sql (k6-p3- prefix). Safe to
-- rerun: with nothing seeded it deletes nothing.
--   psql -h 127.0.0.1 -p 5433 -U qaryati -d qaryati_test -v ON_ERROR_STOP=1 -f tests/performance/p3-cleanup.sql
\set ON_ERROR_STOP on
BEGIN;

DO $$
BEGIN
  IF current_database() <> 'qaryati_test' THEN
    RAISE EXCEPTION 'refusing to clean %: only qaryati_test is allowed', current_database();
  END IF;
END $$;

-- Places first: a nearby_village_id link between seeded villages has no
-- ON DELETE rule and would otherwise block the village delete.
DELETE FROM nearby_place
 WHERE village_id IN (SELECT id FROM village WHERE slug LIKE 'k6-p3-%');
-- Cascades to population_record, historical_event and village_location.
DELETE FROM village WHERE slug LIKE 'k6-p3-%';
DELETE FROM source WHERE title LIKE 'k6-p3-source-%';
-- Audit rows of the benchmark user (e.g. failed logins) reference app_user.
DELETE FROM audit_log
 WHERE user_id IN (SELECT id FROM app_user WHERE username LIKE 'k6-p3-%');
-- Every k6 login registers an auth_session row (user_id has no ON DELETE rule).
DELETE FROM auth_session
 WHERE user_id IN (SELECT id FROM app_user WHERE username LIKE 'k6-p3-%');
DELETE FROM app_user WHERE username LIKE 'k6-p3-%';

COMMIT;

-- Expected: all zero.
SELECT (SELECT count(*) FROM app_user WHERE username LIKE 'k6-p3-%') AS users,
       (SELECT count(*) FROM source WHERE title LIKE 'k6-p3-source-%') AS sources,
       (SELECT count(*) FROM village WHERE slug LIKE 'k6-p3-%') AS villages;
