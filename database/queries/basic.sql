-- basic.sql
--get_patient_appointments
--Patient Features 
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
          AND (coalesce(p_status,'') = '' OR a.status = p_status)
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

--Doctor Features 
CREATE OR REPLACE FUNCTION get_doctor_appointments(
	p_doctorid int,
    p_start TIMESTAMP,
    p_end TIMESTAMP,
	p_status varchar default null::varchar
)
RETURNS REFCURSOR AS $$
DECLARE
    v_out REFCURSOR := 'v_out';
BEGIN
    OPEN v_out FOR
        SELECT
            a.appointment_id,
            a.patient_id,
            p.full_name AS patient_name,
            a.scheduled_start,
            a.scheduled_end,
            a.priority,
            a.patrol_car_id,
			a.doctor_id
        FROM public.appointment a
        JOIN public.patient p
            ON a.patient_id = p.patient_id
        WHERE a.doctor_id = p_doctorid
          AND a.scheduled_start =< p_end
          AND a.scheduled_end >= p_start
		  and (a.status = p_status or coalesce(p_status,'') = '')
        ORDER BY a.scheduled_start;

    RETURN v_out;
END;
$$ LANGUAGE plpgsql;
/*
SELECT get_doctor_appointments(
	32,
    '2026-01-01 00:00:00',
    '2026-12-31 23:59:59'
);
FETCH ALL FROM v_out;
*/
---get_doctor_patients
CREATE OR REPLACE FUNCTION get_doctor_patients(p_doctorid int)
RETURNS REFCURSOR AS $$
DECLARE
    v_out REFCURSOR := 'v_out';
BEGIN
    OPEN v_out FOR
        SELECT
            p.patient_id,
            p.full_name,
            p.date_of_birth,
            p.contact_phone,
            p.contact_email
        FROM public.patient p
        WHERE EXISTS (
            SELECT 1
            FROM public.appointment a
            WHERE a.patient_id = p.patient_id
              AND a.doctor_id = p_doctorid
        )
        OR EXISTS (
            SELECT 1
            FROM public.medical_record m
            WHERE m.patient_id = p.patient_id
              AND m.doctor_id = p_doctorid
        )
        ORDER BY p.full_name;

    RETURN v_out;
END;
$$ LANGUAGE plpgsql;
/*
SELECT get_doctor_patients(
	32
);
FETCH ALL FROM v_out;
*/

--add_patient_condition
CREATE OR REPLACE FUNCTION add_patient_condition(
    p_patient_id INT,
    p_disease_id INT
)
RETURNS BOOLEAN AS $$
BEGIN
    INSERT INTO public.diagnosed_with (
        patient_id,
        disease_id
    )
    VALUES (
        p_patient_id,
        p_disease_id
    )
    ON CONFLICT (patient_id, disease_id) DO NOTHING;

    RETURN TRUE;
END;
$$ LANGUAGE plpgsql;
/*
SELECT add_patient_condition(
	1,2
);
*/

--create_patient_treatment
CREATE OR REPLACE FUNCTION create_patient_treatment(
    p_patient_id INT,
    p_treatment_name VARCHAR,
    p_is_ongoing BOOLEAN DEFAULT TRUE
)
RETURNS INTEGER AS $$
DECLARE
    v_treatment_id INTEGER;
BEGIN
    INSERT INTO public.treatment (
        treatment_name,
        is_ongoing,
        patient_id
    )
    VALUES (
        p_treatment_name,
        p_is_ongoing,
        p_patient_id
    )
    RETURNING treatment_id INTO v_treatment_id;

    RETURN v_treatment_id;
END;
$$ LANGUAGE plpgsql;
/*
SELECT create_patient_treatment(
	11111,'abc',true
);
*/

--update_patient_treatment
CREATE OR REPLACE FUNCTION update_patient_treatment(
    p_treatment_id INT,
    p_treatment_name VARCHAR,
    p_is_ongoing BOOLEAN
)
RETURNS BOOLEAN AS $$
BEGIN
    UPDATE public.treatment t
    SET treatment_name = p_treatment_name,
        is_ongoing = p_is_ongoing
    WHERE t.treatment_id = p_treatment_id
;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Treatment does not exist or doctor is not authorized';
    END IF;

    RETURN TRUE;
END;
$$ LANGUAGE plpgsql;
/*
SELECT update_patient_treatment(
	482,'abcd',false
);
*/

--create_medical_record
CREATE OR REPLACE FUNCTION create_medical_record(
	p_doctor_id int,
    p_appointment_id INT,
    p_symptoms TEXT,
    p_diagnosis TEXT,
    p_treatment_provided TEXT,
    p_diagnosis_datetime TIMESTAMP,
    p_is_remote BOOLEAN DEFAULT FALSE,
    p_patient_verified_at TIMESTAMP DEFAULT NULL,
    p_doctor_signed_at TIMESTAMP DEFAULT NULL
)
RETURNS INTEGER AS $$
DECLARE
    v_patient_id INTEGER;
    v_doctor_id INTEGER;
    v_medical_record_id INTEGER;
BEGIN

    -- Check appointment and doctor ownership
    SELECT patient_id
    INTO v_patient_id
    FROM public.appointment
    WHERE appointment_id = p_appointment_id
      AND doctor_id = p_doctor_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Appointment does not exist or does not belong to this doctor';
    END IF;

    INSERT INTO public.medical_record (
        symptoms,
        diagnosis,
        treatment_provided,
        diagnosis_datetime,
        is_remote,
        patient_verified_at,
        doctor_signed_at,
        retention_end_date,
        patient_id,
        doctor_id
    )
    VALUES (
        p_symptoms,
        p_diagnosis,
        p_treatment_provided,
        p_diagnosis_datetime,
        p_is_remote,
        p_patient_verified_at,
        p_doctor_signed_at,
        NULL,
        v_patient_id,
        p_doctor_id
    )
    RETURNING medical_record_id INTO v_medical_record_id;

    RETURN v_medical_record_id;
END;
$$ LANGUAGE plpgsql;
/*
SELECT create_medical_record(
	1,
    1,
    'Patient has a headache and fever',
    'Common cold',
    'Rest and take prescribed medication',
    '2026-12-07 10:00:00',
    FALSE,
    NULL,
    '2026-12-07 10:30:00'
);
*/

--update_medical_record
CREATE OR REPLACE FUNCTION update_medical_record(
	p_doctor_id int,
    p_medical_record_id INT,
    p_symptoms TEXT,
    p_diagnosis TEXT,
    p_treatment_provided TEXT,
    p_diagnosis_datetime TIMESTAMP,
    p_is_remote BOOLEAN,
    p_is_diagnosis_secret BOOLEAN,
    p_secret_reason TEXT,
    p_patient_verified_at TIMESTAMP,
    p_doctor_signed_at TIMESTAMP
)
RETURNS BOOLEAN AS $$
BEGIN
    UPDATE public.medical_record
    SET symptoms = p_symptoms,
        diagnosis = p_diagnosis,
        treatment_provided = p_treatment_provided,
        diagnosis_datetime = p_diagnosis_datetime,
        is_remote = p_is_remote,
        is_diagnosis_secret = p_is_diagnosis_secret,
        secret_reason = p_secret_reason,
        patient_verified_at = p_patient_verified_at,
        doctor_signed_at = p_doctor_signed_at
    WHERE medical_record_id = p_medical_record_id
      AND doctor_id = p_doctor_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Medical record does not exist or does not belong to this doctor';
    END IF;

    RETURN TRUE;
END;
$$ LANGUAGE plpgsql;

--add_record_evidence
CREATE OR REPLACE FUNCTION add_record_evidence(
    p_medical_record_id INT,
    p_evidence_type VARCHAR,
    p_file_path TEXT,
    p_file_size BIGINT,
    p_file_hash CHAR(64),
    p_recorded_at TIMESTAMP,
    p_stored_at TIMESTAMP
)
RETURNS INTEGER AS $$
DECLARE
    v_evidence_no INTEGER;
BEGIN
    -- Check record access
    IF NOT EXISTS (
        SELECT 1
        FROM public.medical_record
        WHERE medical_record_id = p_medical_record_id
    ) THEN
        RAISE EXCEPTION 'Medical record does not exist or doctor is not authorized';
    END IF;

    -- Prevent concurrent evidence number generation
    PERFORM pg_advisory_xact_lock(p_medical_record_id);

    SELECT COALESCE(MAX(evidence_no), 0) + 1
    INTO v_evidence_no
    FROM public.evidence
    WHERE medical_record_id = p_medical_record_id;

    INSERT INTO public.evidence (
        medical_record_id,
        evidence_no,
        evidence_type,
        file_path,
        file_size,
        file_hash,
        recorded_at,
        stored_at,
        retention_end_date
    )
    VALUES (
        p_medical_record_id,
        v_evidence_no,
        p_evidence_type,
        p_file_path,
        p_file_size,
        p_file_hash,
        p_recorded_at,
        p_stored_at,
        NULL
    );

    RETURN v_evidence_no;
END;
$$ LANGUAGE plpgsql;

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
            file_size,
            file_hash,
            recorded_at,
            stored_at,
            retention_end_date
        FROM public.evidence
        WHERE medical_record_id = p_medical_record_id
        ORDER BY evidence_no;

    RETURN v_out;
END;
$$ LANGUAGE plpgsql;
/*
SELECT get_record_evidence(3);
fetch all in v_out;
*/

--get_doctor_practice
CREATE OR REPLACE FUNCTION get_doctor_practice(p_doctor_id int)
RETURNS REFCURSOR AS $$
DECLARE
    v_out REFCURSOR := 'v_out';
BEGIN
    OPEN v_out FOR
        SELECT
            d.doctor_id,
            d.full_name AS doctor_name,
            d.specialty,
            c.clinic_id,
            c.clinic_address,
            c.clinic_location,
            a.area_id,
            a.geographical_area
        FROM public.doctor d
        JOIN public.clinic c
            ON d.clinic_id = c.clinic_id
        LEFT JOIN public.practices_in pi
            ON d.doctor_id = pi.doctor_id
        LEFT JOIN public.area a
            ON pi.area_id = a.area_id
        WHERE d.doctor_id = p_doctor_id
        ORDER BY a.area_id;

    RETURN v_out;
END;
$$ LANGUAGE plpgsql;
/*
SELECT get_doctor_practice(3);
fetch all in v_out;
*/

--get_doctor_availability
CREATE OR REPLACE FUNCTION get_doctor_availability(
	p_doctor_id int,
    p_start_date DATE DEFAULT NULL,
    p_end_date DATE DEFAULT NULL
)
RETURNS REFCURSOR AS $$
DECLARE
    v_out REFCURSOR := 'v_out';
BEGIN
    OPEN v_out FOR
        SELECT
            doctor_id,
            available_day,
            start_hour,
            end_hour,
            availability_type
        FROM public.doctor_availability
        WHERE doctor_id = p_doctor_id
          AND (p_start_date IS NULL OR available_day >= p_start_date)
          AND (p_end_date IS NULL OR available_day <= p_end_date)
        ORDER BY available_day, start_hour;

    RETURN v_out;
END;
$$ LANGUAGE plpgsql;
/*
SELECT get_doctor_availability(
3,
    '2026-12-01',
    '2026-12-31'
);
fetch all in v_out;
*/

--save_doctor_availability
CREATE OR REPLACE FUNCTION save_doctor_availability(
	p_doctor_id int,
    p_available_day DATE,
    p_start_hour TIME,
    p_end_hour TIME,
    p_availability_type VARCHAR
)
RETURNS BOOLEAN AS $$
BEGIN

    IF p_end_hour <= p_start_hour THEN
        RAISE EXCEPTION 'End hour must be greater than start hour';
    END IF;

    IF p_availability_type NOT IN ('consultation', 'emergency') THEN
        RAISE EXCEPTION 'Invalid availability type';
    END IF;

    INSERT INTO public.doctor_availability (
        doctor_id,
        available_day,
        start_hour,
        end_hour,
        availability_type
    )
    VALUES (
        p_doctor_id,
        p_available_day,
        p_start_hour,
        p_end_hour,
        p_availability_type
    )
    ON CONFLICT (doctor_id, available_day, start_hour)
    DO UPDATE SET
        end_hour = EXCLUDED.end_hour,
        availability_type = EXCLUDED.availability_type;

    RETURN TRUE;
END;
$$ LANGUAGE plpgsql;

/*
SELECT save_doctor_availability(
3,
    '2026-12-10',
    '09:00:00',
    '12:00:00',
    'consultation'
);
*/

--get_appointments
CREATE OR REPLACE FUNCTION get_appointments(
    p_start TIMESTAMP DEFAULT NULL,
    p_end TIMESTAMP DEFAULT NULL,
    p_patient_id INT DEFAULT NULL,
    p_doctor_id INT DEFAULT NULL,
    p_patrol_car_id INT DEFAULT NULL,
    p_area_id INT DEFAULT NULL,
	p_status varchar DEFAULT NULL::Varchar
)
RETURNS REFCURSOR AS $$
DECLARE
    v_out REFCURSOR := 'v_out';
BEGIN
    OPEN v_out FOR
        SELECT
            a.appointment_id,
            a.patient_id,
            p.full_name AS patient_name,
            a.doctor_id,
            d.full_name AS doctor_name,
            a.patrol_car_id,
            a.scheduled_start,
            a.scheduled_end,
            a.priority
        FROM public.appointment a
        JOIN public.patient p
            ON a.patient_id = p.patient_id
        JOIN public.doctor d
            ON a.doctor_id = d.doctor_id
        WHERE
            (p_start IS NULL OR a.scheduled_start < p_end)
            AND (p_end IS NULL OR a.scheduled_end > p_start)
            AND (p_patient_id IS NULL OR a.patient_id = p_patient_id)
            AND (p_doctor_id IS NULL OR a.doctor_id = p_doctor_id)
            AND (p_patrol_car_id IS NULL OR a.patrol_car_id = p_patrol_car_id)
			and (coalesce(p_status,'') = '' or a.status = p_status)
            AND (
                p_area_id IS NULL
                OR EXISTS (
                    SELECT 1
                    FROM public.covers c
                    WHERE c.patrol_car_id = a.patrol_car_id
                      AND c.operation_day = a.scheduled_start::DATE
                      AND c.area_id = p_area_id
                      AND a.scheduled_start::TIME >= c.start_hour
                      AND a.scheduled_end::TIME <= c.end_hour
                )
            )
        ORDER BY a.scheduled_start;

    RETURN v_out;
END;
$$ LANGUAGE plpgsql;
/*
SELECT get_appointments(
    '2026-12-01 00:00:00',
    '2026-12-31 23:59:59'
);
fetch all in v_out;
*/

--get_patrol_car_status

CREATE OR REPLACE FUNCTION get_patrol_car_status(
    p_patrol_car_id INT DEFAULT NULL
)
RETURNS REFCURSOR AS $$
DECLARE
    v_out REFCURSOR := 'v_out';
BEGIN
    OPEN v_out FOR
        SELECT
            patrol_car_id,
            is_available,
            current_location,
            ST_X(current_location) AS longitude,
            ST_Y(current_location) AS latitude
        FROM public.patrol_car
        WHERE p_patrol_car_id IS NULL
           OR patrol_car_id = p_patrol_car_id
        ORDER BY patrol_car_id;

    RETURN v_out;
END;
$$ LANGUAGE plpgsql;
/*
SELECT get_patrol_car_status(1
);
fetch all in v_out;
*/

--update_patrol_car_status
CREATE OR REPLACE FUNCTION update_patrol_car_status(
    p_patrol_car_id INT,
    p_is_available BOOLEAN,
    p_location GEOMETRY(Point, 4326) DEFAULT NULL
)
RETURNS BOOLEAN AS $$
BEGIN
    UPDATE public.patrol_car
    SET is_available = p_is_available,
        current_location = COALESCE(p_location, current_location)
    WHERE patrol_car_id = p_patrol_car_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Patrol car % does not exist', p_patrol_car_id;
    END IF;

    RETURN TRUE;
END;
$$ LANGUAGE plpgsql;
/*
SELECT update_patrol_car_status(
    1,
    FALSE,
    ST_SetSRID(ST_MakePoint(120.9647, 24.8039), 4326)
);
*/

--get_patrol_car_crew
CREATE OR REPLACE FUNCTION get_patrol_car_crew(
    p_patrol_car_id INT
)
RETURNS REFCURSOR AS $$
DECLARE
    v_out REFCURSOR := 'v_out';
BEGIN
    OPEN v_out FOR
        SELECT
            crew_member_id,
            full_name,
            is_available,
            patrol_car_id
        FROM public.crew_member
        WHERE patrol_car_id = p_patrol_car_id
        ORDER BY crew_member_id;

    RETURN v_out;
END;
$$ LANGUAGE plpgsql;
/*
SELECT get_patrol_car_crew(1);
fetch all in v_out;
*/

--update_crew_availability
CREATE OR REPLACE FUNCTION update_crew_availability(
    p_crew_member_id INT,
    p_is_available BOOLEAN
)
RETURNS BOOLEAN AS $$
BEGIN
    UPDATE public.crew_member
    SET is_available = p_is_available
    WHERE crew_member_id = p_crew_member_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Crew member % does not exist', p_crew_member_id;
    END IF;

    RETURN TRUE;
END;
$$ LANGUAGE plpgsql;


--get_patrol_car_equipment

CREATE OR REPLACE FUNCTION get_patrol_car_equipment(
    p_patrol_car_id INT
)
RETURNS REFCURSOR AS $$
DECLARE
    v_out REFCURSOR := 'v_out';
BEGIN
    OPEN v_out FOR
        SELECT
            e.equipment_id,
            e.equipment_name,
            e.equipment_type,
            ew.is_available
        FROM public.equipped_with ew
        JOIN public.equipment e
            ON ew.equipment_id = e.equipment_id
        WHERE ew.patrol_car_id = p_patrol_car_id
        ORDER BY e.equipment_id;

    RETURN v_out;
END;
$$ LANGUAGE plpgsql;
/*
SELECT get_patrol_car_equipment(1);
fetch all in v_out;
*/

--update_equipment_status
CREATE OR REPLACE FUNCTION update_equipment_status(
    p_patrol_car_id INT,
    p_equipment_id INT,
    p_is_available BOOLEAN
)
RETURNS BOOLEAN AS $$
BEGIN
    UPDATE public.equipped_with
    SET is_available = p_is_available
    WHERE patrol_car_id = p_patrol_car_id
      AND equipment_id = p_equipment_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Equipment is not assigned to this patrol car';
    END IF;

    RETURN TRUE;
END;
$$ LANGUAGE plpgsql;


--get_patrol_car_schedule
CREATE OR REPLACE FUNCTION get_patrol_car_schedule(
    p_patrol_car_id INT,
    p_start_date DATE DEFAULT NULL,
    p_end_date DATE DEFAULT NULL
)
RETURNS REFCURSOR AS $$
DECLARE
    v_out REFCURSOR := 'v_out';
BEGIN
    OPEN v_out FOR
        SELECT
            patrol_car_id,
            operation_day,
            hours_available
        FROM public.operating_schedule
        WHERE patrol_car_id = p_patrol_car_id
          AND (p_start_date IS NULL OR operation_day >= p_start_date)
          AND (p_end_date IS NULL OR operation_day <= p_end_date)
        ORDER BY operation_day;

    RETURN v_out;
END;
$$ LANGUAGE plpgsql;
/*
SELECT get_patrol_car_schedule(1);
fetch all in v_out;
*/

--save_patrol_car_schedule
CREATE OR REPLACE FUNCTION save_patrol_car_schedule(
    p_patrol_car_id INT,
    p_operation_day DATE,
    p_hours_available NUMERIC(4,1)
)
RETURNS BOOLEAN AS $$
BEGIN
    INSERT INTO public.operating_schedule (
        patrol_car_id,
        operation_day,
        hours_available
    )
    VALUES (
        p_patrol_car_id,
        p_operation_day,
        p_hours_available
    )
    ON CONFLICT (patrol_car_id, operation_day)
    DO UPDATE SET
        hours_available = EXCLUDED.hours_available;

    RETURN TRUE;
END;
$$ LANGUAGE plpgsql;


--get_patrol_car_coverage
CREATE OR REPLACE FUNCTION get_patrol_car_coverage(
    p_patrol_car_id INT,
    p_operation_day DATE DEFAULT NULL
)
RETURNS REFCURSOR AS $$
DECLARE
    v_out REFCURSOR := 'v_out';
BEGIN
    OPEN v_out FOR
        SELECT
            c.patrol_car_id,
            c.operation_day,
            c.area_id,
            c.start_hour,
            c.end_hour,
            a.geographical_area
        FROM public.covers c
        JOIN public.area a
            ON c.area_id = a.area_id
        WHERE c.patrol_car_id = p_patrol_car_id
          AND (
              p_operation_day IS NULL
              OR c.operation_day = p_operation_day
          )
        ORDER BY c.operation_day, c.start_hour;

    RETURN v_out;
END;
$$ LANGUAGE plpgsql;
/*
SELECT get_patrol_car_coverage(1);
fetch all in v_out;
*/

--save_patrol_car_coverage
CREATE OR REPLACE FUNCTION save_patrol_car_coverage(
    p_patrol_car_id INT,
    p_operation_day DATE,
    p_area_id INT,
    p_start_hour TIME,
    p_end_hour TIME
)
RETURNS BOOLEAN AS $$
BEGIN
    IF p_end_hour <= p_start_hour THEN
        RAISE EXCEPTION 'End hour must be greater than start hour';
    END IF;

    INSERT INTO public.covers (
        patrol_car_id,
        operation_day,
        area_id,
        start_hour,
        end_hour
    )
    VALUES (
        p_patrol_car_id,
        p_operation_day,
        p_area_id,
        p_start_hour,
        p_end_hour
    )
    ON CONFLICT (patrol_car_id, operation_day, area_id)
    DO UPDATE SET
        start_hour = EXCLUDED.start_hour,
        end_hour = EXCLUDED.end_hour;

    RETURN TRUE;

EXCEPTION
    WHEN exclusion_violation THEN
        RAISE EXCEPTION 'Coverage time overlaps with another area assigned to this patrol car';
END;
$$ LANGUAGE plpgsql;

--get_dispatch_candidates
CREATE OR REPLACE FUNCTION get_dispatch_candidates(
    p_operation_day DATE,
    p_area_id INT,
    p_patrol_car_id INT
)
RETURNS REFCURSOR AS $$
DECLARE
    v_out REFCURSOR := 'v_out';
BEGIN
    OPEN v_out FOR
        SELECT
            a.appointment_id,
            a.patient_id,
            p.full_name AS patient_name,
            p.current_location,
            a.doctor_id,
            d.full_name AS doctor_name,
            a.scheduled_start,
            a.scheduled_end,
            a.priority,
            pc.patrol_car_id
        FROM public.appointment a
        JOIN public.patient p
            ON a.patient_id = p.patient_id
        JOIN public.doctor d
            ON a.doctor_id = d.doctor_id
        JOIN public.patrol_car pc
            ON pc.patrol_car_id = p_patrol_car_id
        JOIN public.operating_schedule os
            ON os.patrol_car_id = pc.patrol_car_id
           AND os.operation_day = p_operation_day
        JOIN public.covers c
            ON c.patrol_car_id = pc.patrol_car_id
           AND c.operation_day = p_operation_day
           AND c.area_id = p_area_id
        JOIN public.area ar
            ON ar.area_id = c.area_id
        WHERE a.scheduled_start::DATE = p_operation_day
          AND pc.is_available = TRUE
          AND p.current_location IS NOT NULL
          AND ST_Covers(
              ar.geographical_area,
              p.current_location
          )
          -- Appointment must fit within the coverage time
          AND a.scheduled_start::TIME >= c.start_hour
          AND a.scheduled_end::TIME <= c.end_hour
          -- Appointment must not already be assigned to another car
          AND (
              a.patrol_car_id IS NULL
              OR a.patrol_car_id = p_patrol_car_id
          )
          -- The selected car must not have another overlapping appointment
          AND NOT EXISTS (
              SELECT 1
              FROM public.appointment other_a
              WHERE other_a.patrol_car_id = p_patrol_car_id
                AND other_a.appointment_id <> a.appointment_id
                AND other_a.scheduled_start < a.scheduled_end
                AND other_a.scheduled_end > a.scheduled_start
          )
        ORDER BY a.priority DESC, a.scheduled_start;

    RETURN v_out;
END;
$$ LANGUAGE plpgsql;
/*
SELECT get_dispatch_candidates(
    '2026-12-10',
    2,
    1
);
fetch all in v_out;
*/

--get_traffic_conditions

CREATE OR REPLACE FUNCTION get_traffic_conditions(
    p_start TIMESTAMP DEFAULT NULL,
    p_end TIMESTAMP DEFAULT NULL,
    p_condition_type VARCHAR DEFAULT NULL
)
RETURNS REFCURSOR AS $$
DECLARE
    v_out REFCURSOR := 'v_out';
BEGIN
    OPEN v_out FOR
        SELECT
            condition_id,
            condition_type,
            road_section,
            travel_time,
            start_time,
            end_time
        FROM public.traffic_condition
        WHERE (
            p_start IS NULL
            OR end_time IS NULL
            OR end_time > p_start
        )
          AND (
            p_end IS NULL
            OR start_time < p_end
        )
          AND (
            p_condition_type IS NULL
            OR condition_type = p_condition_type
        )
        ORDER BY start_time DESC;

    RETURN v_out;
END;
$$ LANGUAGE plpgsql;
/*
SELECT get_traffic_conditions(
    '2026-11-1'
);
fetch all in v_out;
*/

--save_traffic_condition

CREATE OR REPLACE FUNCTION save_traffic_condition(
    p_condition_type VARCHAR,
    p_road_section GEOMETRY(LineString, 4326),
    p_travel_time INTERVAL,
    p_start_time TIMESTAMP,
    p_end_time TIMESTAMP DEFAULT NULL,
    p_condition_id INT DEFAULT NULL
)
RETURNS INTEGER AS $$
DECLARE
    v_condition_id INTEGER;
BEGIN
    IF p_condition_id IS NULL THEN

        INSERT INTO public.traffic_condition (
            condition_type,
            road_section,
            travel_time,
            start_time,
            end_time
        )
        VALUES (
            p_condition_type,
            p_road_section,
            p_travel_time,
            p_start_time,
            p_end_time
        )
        RETURNING condition_id INTO v_condition_id;

    ELSE

        UPDATE public.traffic_condition
        SET condition_type = p_condition_type,
            road_section = p_road_section,
            travel_time = p_travel_time,
            start_time = p_start_time,
            end_time = p_end_time
        WHERE condition_id = p_condition_id
        RETURNING condition_id INTO v_condition_id;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Traffic condition % does not exist',
                p_condition_id;
        END IF;

    END IF;

    RETURN v_condition_id;
END;
$$ LANGUAGE plpgsql;
/*
SELECT save_traffic_condition(
    'heavy traffic',
    ST_GeomFromText(
        'LINESTRING(120.96 24.80, 120.97 24.81)',
        4326
    ),
    INTERVAL '20 minutes',
    '2026-12-10 08:00:00',
    NULL,1
);
*/

--get_evidence_access_log
CREATE OR REPLACE FUNCTION get_evidence_access_log(
    p_medical_record_id INT,
    p_evidence_no INT DEFAULT NULL
)
RETURNS REFCURSOR AS $$
DECLARE
    v_out REFCURSOR := 'v_out';
BEGIN
    OPEN v_out FOR
        SELECT
            al.medical_record_id,
            al.log_no,
            al.evidence_no,
            al.access_type,
            al.accessed_at,
            al.user_id,
            u.username,
            u.user_role
        FROM public.access_log al
        JOIN public.app_user u
            ON al.user_id = u.user_id
        WHERE al.medical_record_id = p_medical_record_id
          AND (
              p_evidence_no IS NULL
              OR al.evidence_no = p_evidence_no
          )
        ORDER BY al.accessed_at DESC, al.log_no DESC;

    RETURN v_out;
END;
$$ LANGUAGE plpgsql;
/*
SELECT get_evidence_access_log(
    1
);
fetch all in v_out;
*/

--log_evidence_access
CREATE OR REPLACE FUNCTION log_evidence_access(
    p_medical_record_id INT,
    p_access_type VARCHAR,
	p_user_id INTEGER,
    p_evidence_no INT DEFAULT NULL
)
RETURNS INTEGER AS $$
DECLARE
    v_user_id INTEGER;
    v_log_no INTEGER;
BEGIN
    INSERT INTO public.access_log (
        medical_record_id,
        log_no,
        evidence_no,
        access_type,
        user_id
    )
    VALUES (
        p_medical_record_id,
        NULL,
        p_evidence_no,
        p_access_type,
        p_user_id
    )
    RETURNING log_no INTO v_log_no;

    RETURN v_log_no;
END;
$$ LANGUAGE plpgsql;
/*
SELECT log_evidence_access(
    1,
    'viewed',
	1,
    NULL
);
*/

