-- Review and editor attribution for population_record.
--   updated_by    last substantive editor (not set by reviews or automated recalculation)
--   reviewed_by/at the last completed VERIFIED or REJECTED decision
--   review_reason  reason given with that decision
-- verified_by/verified_at keep meaning "currently active verification".
ALTER TABLE population_record
    ADD COLUMN updated_by    BIGINT REFERENCES app_user(id),
    ADD COLUMN reviewed_by   BIGINT REFERENCES app_user(id),
    ADD COLUMN reviewed_at   TIMESTAMPTZ,
    ADD COLUMN review_reason TEXT;

-- Only copy review metadata that actually exists; rows with missing
-- verified_by or verified_at are left NULL rather than guessed.
UPDATE population_record
   SET reviewed_by = verified_by,
       reviewed_at = verified_at
 WHERE data_status = 'VERIFIED'
   AND verified_by IS NOT NULL
   AND verified_at IS NOT NULL;
