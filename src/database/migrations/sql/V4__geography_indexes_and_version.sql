-- nearby_place: optimistic locking (ADR 003) and duplicate prevention.
ALTER TABLE nearby_place
    ADD COLUMN version    BIGINT      NOT NULL DEFAULT 0,
    ADD COLUMN updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

-- A village can be listed once as a nearby place of another village.
CREATE UNIQUE INDEX ux_nearby_place_village_nearby
    ON nearby_place(village_id, nearby_village_id)
    WHERE nearby_village_id IS NOT NULL;

-- The same name (ignoring case) and type can be listed once per village.
CREATE UNIQUE INDEX ux_nearby_place_village_name_type
    ON nearby_place(village_id, lower(name), place_type);
