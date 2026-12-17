-- Run once after loading the schema and seed data.
-- Expression indexes on ::geography serve ST_DWithin / ST_Distance / <-> on geography;
-- plain GiST indexes on geometry serve ST_Covers / ST_Intersection / DBSCAN.
CREATE INDEX IF NOT EXISTS idx_patient_loc_geog    ON patient    USING GIST ((current_location::geography));
CREATE INDEX IF NOT EXISTS idx_clinic_loc_geog     ON clinic     USING GIST ((clinic_location::geography));
CREATE INDEX IF NOT EXISTS idx_car_loc_geog        ON patrol_car USING GIST ((current_location::geography));
CREATE INDEX IF NOT EXISTS idx_route_path_geog     ON route      USING GIST ((path::geography));
CREATE INDEX IF NOT EXISTS idx_traffic_section_geog ON traffic_condition USING GIST ((road_section::geography));
CREATE INDEX IF NOT EXISTS idx_area_geom           ON area       USING GIST (geographical_area);
CREATE INDEX IF NOT EXISTS idx_area_geog           ON area       USING GIST ((geographical_area::geography));
CREATE INDEX IF NOT EXISTS idx_patient_loc         ON patient    USING GIST (current_location);
CREATE INDEX IF NOT EXISTS idx_route_path          ON route      USING GIST (path);
ANALYZE patient; ANALYZE clinic; ANALYZE patrol_car; ANALYZE area; ANALYZE route; ANALYZE traffic_condition;
