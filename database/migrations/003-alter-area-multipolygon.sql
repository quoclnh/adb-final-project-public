BEGIN;

ALTER TABLE area
ALTER COLUMN geographical_area
TYPE geometry(MultiPolygon, 4326)
USING ST_Multi(geographical_area);

COMMIT;
