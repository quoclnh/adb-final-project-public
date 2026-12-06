-- basic.sql
--get_patient_appointments
CREATE OR REPLACE FUNCTION get_patient_appointments(
    p_id INT,
    p_startdate TIMESTAMP DEFAULT NULL,
    p_enddate TIMESTAMP DEFAULT NULL,
    p_status VARCHAR DEFAULT NULL
)
RETURNS REFCURSOR AS $$
DECLARE
    v_out REFCURSOR := 'v_out';
BEGIN
    OPEN v_out FOR
        SELECT
            a.appointment_id,
            a.scheduled_start,
            a.scheduled_end,
            a.priority,
            a.status,
            d.doctor_id,
            d.full_name AS doctor_name,
            d.specialty,
            c.patrol_car_id
        FROM public.appointment a
        JOIN public.doctor d
            ON a.doctor_id = d.doctor_id
        LEFT JOIN public.patrol_car c
            ON a.patrol_car_id = c.patrol_car_id
        WHERE a.patient_id = p_id
          AND (p_startdate IS NULL OR a.scheduled_start >= p_startdate)
          AND (p_enddate IS NULL OR a.scheduled_end <= p_enddate)
          AND (p_status IS NULL OR a.status = p_status)
        ORDER BY a.scheduled_start;

    RETURN v_out;
END;
$$ LANGUAGE plpgsql;
--example execute function 
--SELECT get_patient_appointments(
--    1,
--    '2026-01-01',
--    '2026-12-31'
--);
--FETCH ALL FROM v_out;
--COMMIT;

--create appoitment

CREATE OR REPLACE FUNCTION create_appointment(
    p_patient_id INT,
    p_doctor_id INT,
    p_start TIMESTAMP,
    p_end TIMESTAMP,
    p_priority INT DEFAULT 1,
    p_patrol_car_id INT DEFAULT NULL
)
RETURNS INTEGER AS $$
DECLARE
    v_appointment_id INTEGER;
    v_available BOOLEAN;
BEGIN
    -- Check patient
    IF NOT EXISTS (
        SELECT 1
        FROM public.patient
        WHERE patient_id = p_patient_id
    ) THEN
        RAISE EXCEPTION 'Patient % does not exist', p_patient_id;
    END IF;

    -- Check doctor availability
    SELECT is_available
    INTO v_available
    FROM public.doctor
    WHERE doctor_id = p_doctor_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Doctor % does not exist', p_doctor_id;
    END IF;

    IF NOT v_available THEN
        RAISE EXCEPTION 'Doctor % is unavailable', p_doctor_id;
    END IF;

    -- Check doctor's working schedule
    IF NOT EXISTS (
        SELECT 1
        FROM public.doctor_availability
        WHERE doctor_id = p_doctor_id
          AND available_day = p_start::DATE
          AND start_hour <= p_start::TIME
          AND end_hour >= p_end::TIME
    ) THEN
        RAISE EXCEPTION 'Doctor has no suitable working session';
    END IF;

    -- Check patrol car if assigned
    IF p_patrol_car_id IS NOT NULL THEN

        SELECT is_available
        INTO v_available
        FROM public.patrol_car
        WHERE patrol_car_id = p_patrol_car_id;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Patrol car % does not exist', p_patrol_car_id;
        END IF;

        IF NOT v_available THEN
            RAISE EXCEPTION 'Patrol car % is unavailable', p_patrol_car_id;
        END IF;

        IF NOT EXISTS (
            SELECT 1
            FROM public.operating_schedule
            WHERE patrol_car_id = p_patrol_car_id
              AND operation_day = p_start::DATE
        ) THEN
            RAISE EXCEPTION 'Patrol car has no operating schedule on this date';
        END IF;
    END IF;

    -- Insert appointment
    INSERT INTO public.appointment (
        patient_id,
        doctor_id,
        scheduled_start,
        scheduled_end,
        priority,
        patrol_car_id,
		status
    )
    VALUES (
        p_patient_id,
        p_doctor_id,
        p_start,
        p_end,
        p_priority,
        p_patrol_car_id,
		'init'
    )
    RETURNING appointment_id INTO v_appointment_id;

    RETURN v_appointment_id;

EXCEPTION
    WHEN exclusion_violation THEN
        RAISE EXCEPTION 'Scheduling conflict: patient, doctor or patrol car is already booked';
END;
$$ LANGUAGE plpgsql;
/*
SELECT create_appointment(
    1,
    1,
    '2026-11-14 09:00:00',
    '2026-11-14 10:00:00',
    1,
    6
);
*/

--appointment
CREATE OR REPLACE FUNCTION update_appointment(
    p_appointment_id INT,
    p_doctor_id INT,
    p_start TIMESTAMP,
    p_end TIMESTAMP,
    p_priority INT,
    p_patrol_car_id INT
)
RETURNS BOOLEAN AS $$
DECLARE
    v_patient_id INTEGER;
    v_available BOOLEAN;
BEGIN
    SELECT patient_id
    INTO v_patient_id
    FROM public.appointment
    WHERE appointment_id = p_appointment_id
      AND status = 'scheduled';

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Appointment does not exist or is not scheduled';
    END IF;

    -- Check doctor
    SELECT is_available
    INTO v_available
    FROM public.doctor
    WHERE doctor_id = p_doctor_id;

    IF NOT FOUND OR NOT v_available THEN
        RAISE EXCEPTION 'Doctor does not exist or is unavailable';
    END IF;

    -- Check doctor schedule
    IF NOT EXISTS (
        SELECT 1
        FROM public.doctor_availability
        WHERE doctor_id = p_doctor_id
          AND available_day = p_start::DATE
          AND start_hour <= p_start::TIME
          AND end_hour >= p_end::TIME
    ) THEN
        RAISE EXCEPTION 'Doctor has no suitable working session';
    END IF;

    -- Check car
    IF p_patrol_car_id IS NOT NULL THEN

        SELECT is_available
        INTO v_available
        FROM public.patrol_car
        WHERE patrol_car_id = p_patrol_car_id;

        IF NOT FOUND OR NOT v_available THEN
            RAISE EXCEPTION 'Patrol car does not exist or is unavailable';
        END IF;

        IF NOT EXISTS (
            SELECT 1
            FROM public.operating_schedule
            WHERE patrol_car_id = p_patrol_car_id
              AND operation_day = p_start::DATE
        ) THEN
            RAISE EXCEPTION 'Patrol car has no operating schedule';
        END IF;
    END IF;

    UPDATE public.appointment
    SET doctor_id = p_doctor_id,
        scheduled_start = p_start,
        scheduled_end = p_end,
        priority = p_priority,
        patrol_car_id = p_patrol_car_id
    WHERE appointment_id = p_appointment_id;

    RETURN TRUE;

EXCEPTION
    WHEN exclusion_violation THEN
        RAISE EXCEPTION 'Scheduling conflict: patient, doctor or patrol car is already booked';
END;
$$ LANGUAGE plpgsql;
--
/*
SELECT update_appointment(
    1,
    1,
    '2026-12-11 18:00:00',
    '2026-12-11 19:00:00',
    4,
    1
);
*/

--appointment
CREATE OR REPLACE FUNCTION cancel_appointment(
    p_appointment_id INT
)
RETURNS BOOLEAN AS $$
BEGIN
    UPDATE public.appointment
    SET status = 'cancelled'
    WHERE appointment_id = p_appointment_id
      AND status = 'scheduled';

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Appointment does not exist or cannot be cancelled';
    END IF;

    RETURN TRUE;
END;
$$ LANGUAGE plpgsql;
/*
SELECT cancel_appointment(
    1
);
*/


--get_patient_conditions
CREATE OR REPLACE FUNCTION get_patient_conditions(p_id INT)
RETURNS REFCURSOR AS $$
DECLARE
    v_out REFCURSOR := 'v_out';
BEGIN
    OPEN v_out FOR
        SELECT
            d.disease_id,
            d.disease_name,
			dw.patient_id
        FROM public.diagnosed_with dw
        JOIN public.disease d
            ON dw.disease_id = d.disease_id
        WHERE dw.patient_id = p_id
        ORDER BY d.disease_name;

    RETURN v_out;
END;
$$ LANGUAGE plpgsql;

--
/*

SELECT get_patient_conditions(4);
FETCH ALL FROM v_out;
*/

--get_patient_treatments
CREATE OR REPLACE FUNCTION get_patient_treatments(p_id INT)
RETURNS REFCURSOR AS $$
DECLARE
    v_out REFCURSOR := 'v_out';
BEGIN
    OPEN v_out FOR
        SELECT
            treatment_id,
            treatment_name,
            is_ongoing,
			patient_id
        FROM public.treatment
        WHERE patient_id = p_id
        ORDER BY treatment_id;

    RETURN v_out;
END;
$$ LANGUAGE plpgsql;
--
/*
SELECT get_patient_treatments(4);
FETCH ALL FROM v_out;
*/

--get_patient_medical_records
CREATE OR REPLACE FUNCTION get_patient_medical_records(p_id INT)
RETURNS REFCURSOR AS $$
DECLARE
    v_out REFCURSOR := 'v_out';
BEGIN
    OPEN v_out FOR
        SELECT
			medical_record.patient_id,
			my_medical_record.*
        FROM public.medical_record
		join public.my_medical_record
			on medical_record.medical_record_id = medical_record.medical_record_id
        WHERE medical_record.patient_id = p_id
        ORDER BY diagnosis_datetime DESC;

    RETURN v_out;
END;
$$ LANGUAGE plpgsql;
--
/*
SELECT get_patient_medical_records(1);
FETCH ALL FROM v_out;
*/

--get_record_evidence
CREATE OR REPLACE FUNCTION get_record_evidence(
    p_medical_record_id INT
)
RETURNS REFCURSOR AS $$
DECLARE
    v_out REFCURSOR := 'v_out';
BEGIN
    OPEN v_out FOR
        SELECT
            medical_record_id,
            evidence_no,
            evidence_type,
            file_path,
            recorded_at
        FROM public.my_evidence
        WHERE medical_record_id = p_medical_record_id
        ORDER BY evidence_no;

    RETURN v_out;
END;
$$ LANGUAGE plpgsql;
/*
SELECT get_record_evidence(1);
FETCH ALL FROM v_out;
*/

--get_record_consents
CREATE OR REPLACE FUNCTION get_record_consents(
    p_medical_record_id INT
)
RETURNS REFCURSOR AS $$
DECLARE
    v_out REFCURSOR := 'v_out';
BEGIN
    OPEN v_out FOR
        SELECT
            c.medical_record_id,
            c.consent_type,
            c.agreed_by,
            c.agreed_at,
			m.patient_id
        FROM public.consent c
        JOIN public.medical_record m
            ON c.medical_record_id = m.medical_record_id
        WHERE c.medical_record_id = p_medical_record_id
        ORDER BY c.agreed_at;

    RETURN v_out;
END;
$$ LANGUAGE plpgsql;
/*
SELECT get_record_consents(36);
FETCH ALL FROM v_out;
*/

--get_patient_profile

CREATE OR REPLACE FUNCTION get_patient_profile(p_id INT)
RETURNS REFCURSOR AS $$
DECLARE
    v_out REFCURSOR := 'v_out';
BEGIN
    OPEN v_out FOR
        SELECT
            patient_id,
            full_name,
            identity_number,
            date_of_birth,
            contact_phone,
            contact_email,
            emergency_contact_name,
            emergency_contact_phone,
            current_address,
            current_location
        FROM public.patient
        WHERE patient_id = p_id;

    RETURN v_out;
END;
$$ LANGUAGE plpgsql;

/*
SELECT get_patient_profile(36);
FETCH ALL FROM v_out;
*/

--update_patient_profile
CREATE OR REPLACE FUNCTION update_patient_profile(
    p_id INT,
    p_phone VARCHAR,
    p_email VARCHAR,
    p_address TEXT,
    p_location GEOMETRY(Point, 4326)
)
RETURNS BOOLEAN AS $$
BEGIN
    UPDATE public.patient
    SET contact_phone = p_phone,
        contact_email = p_email,
        current_address = p_address,
        current_location = p_location
    WHERE patient_id = p_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Patient % does not exist', p_id;
    END IF;

    RETURN TRUE;
END;
$$ LANGUAGE plpgsql;

/*
SELECT update_patient_profile(36,'1232','123','123','0101000020E6100000753C66A032465E40DECB7D7214B83840');
*/

--get_emergency_locations
CREATE OR REPLACE FUNCTION get_emergency_locations(p_id INT)
RETURNS REFCURSOR AS $$
DECLARE
    v_out REFCURSOR := 'v_out';
BEGIN
    OPEN v_out FOR
        SELECT
            patient_id,
            location_no,
            location,
            ST_X(location) AS longitude,
            ST_Y(location) AS latitude
        FROM public.emergency_location
        WHERE patient_id = p_id
        ORDER BY location_no;

    RETURN v_out;
END;
$$ LANGUAGE plpgsql;
/*
SELECT get_emergency_locations(1);
FETCH ALL FROM v_out;
*/

--save_emergency_location
CREATE OR REPLACE FUNCTION save_emergency_location(
    p_id INT,
    p_location_no INT,
    p_location GEOMETRY(Point, 4326)
)
RETURNS BOOLEAN AS $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM public.patient
        WHERE patient_id = p_id
    ) THEN
        RAISE EXCEPTION 'Patient % does not exist', p_id;
    END IF;

    INSERT INTO public.emergency_location (
        patient_id,
        location_no,
        location
    )
    VALUES (
        p_id,
        p_location_no,
        p_location
    )
    ON CONFLICT (patient_id, location_no)
    DO UPDATE SET
        location = EXCLUDED.location;

    RETURN TRUE;
END;
$$ LANGUAGE plpgsql;
/*
SELECT save_emergency_location(
    1,
    1,
    ST_SetSRID(ST_MakePoint(120.9647, 24.8039), 4326)
);
*/

--delete_emergency_location
CREATE OR REPLACE FUNCTION delete_emergency_location(
    p_id INT,
    p_location_no INT
)
RETURNS BOOLEAN AS $$
BEGIN
    DELETE FROM public.emergency_location
    WHERE patient_id = p_id
      AND location_no = p_location_no;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Emergency location does not exist';
    END IF;

    RETURN TRUE;
END;
$$ LANGUAGE plpgsql;
