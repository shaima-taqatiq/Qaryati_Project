-- Timeline index (ADR 008, supersedes ADR 006). Matches the timeline ORDER BY
-- (year_from, year_to ASC NULLS LAST, id) so a page is read in index order
-- instead of sorting all of a village's events. Its village_id prefix covers
-- every lookup the old single-column index served.
CREATE INDEX ix_historical_event_timeline
    ON historical_event (village_id, year_from, year_to, id);
DROP INDEX idx_historical_event_village;
