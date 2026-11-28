-- 04-indexes.sql
-- Run after 03-tables.sql:  psql -d healthcare_db -f sql/04-indexes.sql
-- Section 10 of schema_final.sql, word for word.

-- =====================================================================
-- 10. Indexes
-- Primary keys, unique columns and EXCLUDE constraints already have their own index.
-- These add the foreign keys and filters that the queries use, and the spatial columns.
-- =====================================================================

CREATE INDEX doctor_clinic_idx           ON doctor (clinic_id);
CREATE INDEX treatment_patient_idx       ON treatment (patient_id);
CREATE INDEX diagnosed_with_disease_idx  ON diagnosed_with (disease_id);
CREATE INDEX practices_in_area_idx       ON practices_in (area_id);            -- doctors of an area
CREATE INDEX covers_area_day_idx         ON covers (area_id, operation_day);   -- cars of an area on a date
CREATE INDEX crew_member_car_idx         ON crew_member (patrol_car_id);
CREATE INDEX equipped_with_equipment_idx ON equipped_with (equipment_id);
CREATE INDEX appointment_start_idx       ON appointment (scheduled_start);     -- appointments of a day
CREATE INDEX appointment_patient_idx     ON appointment (patient_id, scheduled_start);
CREATE INDEX appointment_doctor_idx      ON appointment (doctor_id, scheduled_start);
CREATE INDEX appointment_car_idx         ON appointment (patrol_car_id, scheduled_start);
CREATE INDEX medical_record_patient_idx  ON medical_record (patient_id, diagnosis_datetime);
CREATE INDEX medical_record_doctor_idx   ON medical_record (doctor_id);
CREATE INDEX evidence_retention_idx      ON evidence (retention_end_date);     -- files whose retention ends
CREATE INDEX access_log_user_idx         ON access_log (user_id, accessed_at);
CREATE INDEX route_patient_idx           ON route (patient_id);
CREATE INDEX traffic_time_idx            ON traffic_condition (start_time, end_time);

CREATE INDEX patient_location_gist    ON patient USING GIST (current_location);
CREATE INDEX clinic_location_gist     ON clinic USING GIST (clinic_location);
CREATE INDEX emergency_location_gist  ON emergency_location USING GIST (location);
CREATE INDEX area_geom_gist           ON area USING GIST (geographical_area);
CREATE INDEX patrol_car_location_gist ON patrol_car USING GIST (current_location);
CREATE INDEX route_path_gist          ON route USING GIST (path);
CREATE INDEX traffic_road_gist        ON traffic_condition USING GIST (road_section);
