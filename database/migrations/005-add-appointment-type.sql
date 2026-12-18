BEGIN;

ALTER TABLE appointment
    ADD COLUMN IF NOT EXISTS appointment_type VARCHAR(30);

UPDATE appointment
SET appointment_type = CASE
    WHEN patrol_car_id IS NOT NULL THEN 'Clinic pickup'
    ELSE 'Online consultation'
END
WHERE appointment_type IS NULL;

ALTER TABLE appointment
    ALTER COLUMN appointment_type SET DEFAULT 'Online consultation',
    ALTER COLUMN appointment_type SET NOT NULL;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'appointment'::regclass
          AND conname = 'appointment_type_check'
    ) THEN
        ALTER TABLE appointment
            ADD CONSTRAINT appointment_type_check
            CHECK (appointment_type IN ('Clinic pickup', 'Online consultation'));
    END IF;
END
$$;

CREATE OR REPLACE FUNCTION cw_reserve(
    p_doctor int,
    p_patient int,
    p_day date,
    p_time time,
    p_edit int,
    p_pickup boolean
)
RETURNS int LANGUAGE plpgsql VOLATILE AS $body$
DECLARE
    vehicle int;
    result int;
BEGIN
    PERFORM 1 FROM doctor WHERE doctor_id = p_doctor FOR UPDATE;
    SELECT s.car INTO vehicle
    FROM cw_slots(p_doctor, p_day, p_patient, p_edit, p_pickup) s
    WHERE s.day::date = p_day AND s.t::time = p_time;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Time unavailable. Refresh and select another slot.';
    END IF;

    IF p_edit IS NULL THEN
        INSERT INTO appointment (
            doctor_id, patient_id, scheduled_start, scheduled_end,
            patrol_car_id, appointment_type, status
        )
        VALUES (
            p_doctor, p_patient, p_day + p_time, p_day + p_time + interval '30 minutes',
            vehicle,
            CASE WHEN p_pickup THEN 'Clinic pickup' ELSE 'Online consultation' END,
            'scheduled'
        )
        RETURNING appointment_id INTO result;
    ELSE
        UPDATE appointment
        SET doctor_id = p_doctor,
            scheduled_start = p_day + p_time,
            scheduled_end = p_day + p_time + interval '30 minutes',
            patrol_car_id = vehicle,
            appointment_type = CASE WHEN p_pickup THEN 'Clinic pickup' ELSE 'Online consultation' END
        WHERE appointment_id = p_edit
          AND patient_id = p_patient
          AND coalesce(status, 'scheduled') IN ('init', 'scheduled', 'requested')
          AND scheduled_start > (now() AT TIME ZONE 'Asia/Taipei')
        RETURNING appointment_id INTO result;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'This visit cannot be rescheduled.';
        END IF;
    END IF;
    RETURN result;
END
$body$;

COMMIT;
