-- basic.sql
-- Return a doctor's appointments within an optional time range.
-- The application should pass the authenticated doctor's ID from trusted
-- server-side code and enforce that the caller may access this doctor's data.

CREATE OR REPLACE FUNCTION get_doctor_appointments(
    p_doctor_id BIGINT,
    p_from TIMESTAMPTZ DEFAULT NULL,
    p_to TIMESTAMPTZ DEFAULT NULL
)
RETURNS TABLE (
    appointment_id BIGINT,
    scheduled_start TIMESTAMPTZ,
    scheduled_end TIMESTAMPTZ,
    priority VARCHAR,
    status VARCHAR,
    patient_id BIGINT,
    patient_name VARCHAR,
    patrol_car_id BIGINT
)
LANGUAGE sql
STABLE
AS $$
    SELECT
        a.appointment_id,
        a.scheduled_start,
        a.scheduled_end,
        a.priority,
        a.status,
        p.patient_id,
        p.full_name AS patient_name,
        a.patrol_car_id
    FROM appointment AS a
    JOIN patient AS p
        ON p.patient_id = a.patient_id
    WHERE a.doctor_id = p_doctor_id
      AND (p_from IS NULL OR a.scheduled_start >= p_from)
      AND (p_to IS NULL OR a.scheduled_start < p_to)
    ORDER BY a.scheduled_start, a.appointment_id;
$$;
