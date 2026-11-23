-- Controlled data for tests/performance/p3-read.js. NOT RUN AUTOMATICALLY.
-- Only for the local qaryati_test database; see docs/performance-p3.md.
--   psql -h 127.0.0.1 -p 5433 -U qaryati -d qaryati_test -v ON_ERROR_STOP=1 \
--        -v bench_password_hash="$HASH" -f tests/performance/p3-seed.sql
-- HASH is an argon2 hash of the benchmark password (never stored in a file).
-- Every row carries the k6-p3- prefix; p3-cleanup.sql removes exactly these.
-- Volumes mirror the measured probe: 200 villages with 30 population records,
-- 25 events, 10 nearby places and a location each, plus one large village
-- (k6-p3-201) with 20000 events. setseed() makes reruns reproducible.
\set ON_ERROR_STOP on
BEGIN;

DO $$
BEGIN
  IF current_database() <> 'qaryati_test' THEN
    RAISE EXCEPTION 'refusing to seed %: only qaryati_test is allowed', current_database();
  END IF;
  IF EXISTS (SELECT 1 FROM village WHERE slug LIKE 'k6-p3-%')
     OR EXISTS (SELECT 1 FROM app_user WHERE username LIKE 'k6-p3-%') THEN
    RAISE EXCEPTION 'k6-p3 data already present; run p3-cleanup.sql first';
  END IF;
END $$;

SELECT setseed(0.42);

-- Read-only benchmark login (VIEWER).
INSERT INTO app_user (username, email, password_hash, role)
VALUES ('k6-p3-viewer', 'k6-p3-viewer@test.local', :'bench_password_hash', 'VIEWER');

INSERT INTO source (title, source_type)
SELECT 'k6-p3-source-' || s, 'CENSUS' FROM generate_series(1, 3) s;

INSERT INTO village (slug, name_ar, name_en, governorate_id)
SELECT 'k6-p3-' || g, 'قرية ' || g, 'Village ' || g, 4 FROM generate_series(1, 201) g;

-- Population: 10 decades x 3 sources per village. Statuses rotate
-- deterministically, so every village has PENDING, DISPUTED and REJECTED rows.
INSERT INTO population_record (village_id, population_value, reference_year, source_id, data_status)
SELECT v.id, (random() * 5000)::int, 1900 + y * 10, s.id,
       (ARRAY['PENDING', 'DISPUTED', 'REJECTED'])[1 + (y + s.n) % 3]
  FROM village v, generate_series(0, 9) y,
       (SELECT id, row_number() OVER (ORDER BY id) AS n FROM source WHERE title LIKE 'k6-p3-source-%') s
 WHERE v.slug LIKE 'k6-p3-%';

-- Timeline: 25 events per village (about 10 % undated), 20000 for k6-p3-201.
INSERT INTO historical_event (village_id, year_from, year_to, title, source_id)
SELECT e.village_id, e.y,
       CASE WHEN e.y IS NOT NULL AND random() < 0.4 THEN e.y + (random() * 10)::int END,
       'k6-p3 event ' || e.g,
       (SELECT id FROM source WHERE title = 'k6-p3-source-1')
  FROM (SELECT v.id AS village_id, g,
               CASE WHEN random() < 0.1 THEN NULL ELSE 1500 + (random() * 520)::int END AS y
          FROM village v,
               generate_series(1, CASE WHEN v.slug = 'k6-p3-201' THEN 20000 ELSE 25 END) g
         WHERE v.slug LIKE 'k6-p3-%') e;

INSERT INTO nearby_place (village_id, name, place_type, distance_km)
SELECT v.id, 'k6-p3 place ' || g, 'CITY',
       CASE WHEN random() < 0.2 THEN NULL ELSE round((random() * 50)::numeric, 2) END
  FROM village v, generate_series(1, 10) g
 WHERE v.slug LIKE 'k6-p3-%';

INSERT INTO village_location (village_id, latitude, longitude, description)
SELECT v.id, round((31 + random())::numeric, 6), round((35 + random())::numeric, 6), 'k6-p3'
  FROM village v WHERE v.slug LIKE 'k6-p3-%';

COMMIT;

ANALYZE app_user, village, population_record, historical_event, nearby_place, village_location;

-- Fixture counts (expected: 1 | 3 | 201 | 6030 | 25000 | 2010 | 201).
SELECT (SELECT count(*) FROM app_user WHERE username LIKE 'k6-p3-%') AS users,
       (SELECT count(*) FROM source WHERE title LIKE 'k6-p3-source-%') AS sources,
       (SELECT count(*) FROM village WHERE slug LIKE 'k6-p3-%') AS villages,
       (SELECT count(*) FROM population_record p JOIN village v ON v.id = p.village_id WHERE v.slug LIKE 'k6-p3-%') AS population,
       (SELECT count(*) FROM historical_event e JOIN village v ON v.id = e.village_id WHERE v.slug LIKE 'k6-p3-%') AS events,
       (SELECT count(*) FROM nearby_place n JOIN village v ON v.id = n.village_id WHERE v.slug LIKE 'k6-p3-%') AS places,
       (SELECT count(*) FROM village_location l JOIN village v ON v.id = l.village_id WHERE v.slug LIKE 'k6-p3-%') AS locations;

-- Values for k6: VILLAGE_IDS (typical villages) and BIG_VILLAGE_ID.
SELECT string_agg(id::text, ',' ORDER BY id) AS village_ids
  FROM village WHERE slug LIKE 'k6-p3-%' AND slug <> 'k6-p3-201';
SELECT id AS big_village_id FROM village WHERE slug = 'k6-p3-201';
