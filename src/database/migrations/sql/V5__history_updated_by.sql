-- Latest substantive editor of history content (ADR 007), used for the
-- reviewer-independence check. Set only by content edits (PUT), never by
-- creation or a review decision.
ALTER TABLE historical_overview
    ADD COLUMN updated_by BIGINT REFERENCES app_user(id);
ALTER TABLE historical_event
    ADD COLUMN updated_by BIGINT REFERENCES app_user(id);

-- Before V5 the latest editor was read from audit_log; carry it over so
-- records edited earlier keep the same independence check.
UPDATE historical_overview o
   SET updated_by = (SELECT a.user_id FROM audit_log a
                      WHERE a.entity_type = 'HistoricalOverview'
                        AND a.entity_id = o.village_id
                        AND a.action = 'UPDATE'
                      ORDER BY a.id DESC LIMIT 1);
UPDATE historical_event e
   SET updated_by = (SELECT a.user_id FROM audit_log a
                      WHERE a.entity_type = 'HistoricalEvent'
                        AND a.entity_id = e.id
                        AND a.action = 'UPDATE'
                      ORDER BY a.id DESC LIMIT 1);
