-- basic.sql (Updated: SELECT functions converted from REFCURSOR to RETURNS TABLE)

-- ============================================================================
-- DROP OLD FUNCTIONS (Required before changing return type from REFCURSOR to TABLE)
-- ============================================================================
DROP FUNCTION IF EXISTS get_patient_appointments(INT, TIMESTAMP, TIMESTAMP, VARCHAR);
DROP FUNCTION IF EXISTS get_patient_conditions(INT);
DROP FUNCTION IF EXISTS get_patient_treatments(INT);
DROP FUNCTION IF EXISTS get_patient_medical_records(INT);
DROP FUNCTION IF EXISTS get_record_evidence(INT);
DROP FUNCTION IF EXISTS get_record_evidence_my(INT);
DROP FUNCTION IF EXISTS get_record_consents(INT);
DROP FUNCTION IF EXISTS get_patient_profile(INT);
DROP FUNCTION IF EXISTS get_emergency_locations(INT);
DROP FUNCTION IF EXISTS get_doctor_appointments(INT, TIMESTAMP, TIMESTAMP, VARCHAR);
DROP FUNCTION IF EXISTS get_doctor_patients(INT);
DROP FUNCTION IF EXISTS get_doctor_practice(INT);
DROP FUNCTION IF EXISTS get_doctor_availability(INT, DATE, DATE);
DROP FUNCTION IF EXISTS get_appointments(TIMESTAMP, TIMESTAMP, INT, INT, INT, INT, VARCHAR);
DROP FUNCTION IF EXISTS get_patrol_car_status(INT);
DROP FUNCTION IF EXISTS get_patrol_car_crew(INT);
DROP FUNCTION IF EXISTS get_patrol_car_equipment(INT);
DROP FUNCTION IF EXISTS get_patrol_car_schedule(INT, DATE, DATE);
DROP FUNCTION IF EXISTS get_patrol_car_coverage(INT, DATE);
DROP FUNCTION IF EXISTS get_dispatch_candidates(DATE, INT, INT);
DROP FUNCTION IF EXISTS get_traffic_conditions(TIMESTAMP, TIMESTAMP, VARCHAR);
DROP FUNCTION IF EXISTS get_evidence_access_log(INT, INT);

-- ============================================================================
-- Patient Features
-- ============================================================================

-- get_patient_appointments
CREATE OR REPLACE FUNCTION get_patient_appointments(
    p_id INT,
    p_startdate TIMESTAMP DEFAULT NULL,
    p_enddate TIMESTAMP DEFAULT NULL,
    p_status VARCHAR DEFAULT NULL
)
RETURNS TABLE (
    appointment_id INT,
    scheduled_start TIMESTAMP,
    scheduled_end TIMESTAMP,
    priority INT,
    status VARCHAR,
    doctor_id INT,
    doctor_name VARCHAR,
    specialty VARCHAR,
    patrol_car_id INT
) AS $$
BEGIN
    RETURN QUERY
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
      AND (COALESCE(p_status, '') = '' OR a.status = p_status)
    ORDER BY a.scheduled_start;
END;
$$ LANGUAGE plpgsql;
-- example execute function
-- SELECT * FROM get_patient_appointments(1, '2026-01-01', '2026-12-31');

-- create_appointment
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

-- update_appointment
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

-- cancel_appointment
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
SELECT cancel_appointment(1);
*/

-- get_patient_conditions
CREATE OR REPLACE FUNCTION get_patient_conditions(p_id INT)
RETURNS TABLE (
    disease_id INT,
    disease_name VARCHAR,
    patient_id INT
) AS $$
BEGIN
    RETURN QUERY
    SELECT
        d.disease_id,
        d.disease_name,
        dw.patient_id
    FROM public.diagnosed_with dw
    JOIN public.disease d
        ON dw.disease_id = d.disease_id
    WHERE dw.patient_id = p_id
    ORDER BY d.disease_name;
END;
$$ LANGUAGE plpgsql;
/*
SELECT * FROM get_patient_conditions(4);
*/

-- get_patient_treatments
CREATE OR REPLACE FUNCTION get_patient_treatments(p_id INT)
RETURNS TABLE (
    treatment_id INT,
    treatment_name VARCHAR,
    is_ongoing BOOLEAN,
    patient_id INT
) AS $$
BEGIN
    RETURN QUERY
    SELECT
        t.treatment_id,
        t.treatment_name,
        t.is_ongoing,
        t.patient_id
    FROM public.treatment t
    WHERE t.patient_id = p_id
    ORDER BY t.treatment_id;
END;
$$ LANGUAGE plpgsql;
/*
SELECT * FROM get_patient_treatments(4);
*/

-- get_patient_medical_records
-- NOTE: Fixed self-join bug from original file (mr.medical_record_id = mmr.medical_record_id).
-- Adjust the columns below if public.my_medical_record has additional/different columns.
CREATE OR REPLACE FUNCTION get_patient_medical_records(p_id INT)
RETURNS TABLE (
    patient_id INT,
    medical_record_id INT,
    symptoms TEXT,
    diagnosis TEXT,
    treatment_provided TEXT,
    diagnosis_datetime TIMESTAMP
) AS $$
BEGIN
    RETURN QUERY
    SELECT
        mr.patient_id,
        mmr.medical_record_id,
        mmr.symptoms,
        mmr.diagnosis,
        mmr.treatment_provided,
        mmr.diagnosis_datetime
    FROM public.medical_record mr
    JOIN public.my_medical_record mmr
        ON mr.medical_record_id = mmr.medical_record_id
    WHERE mr.patient_id = p_id
    ORDER BY mmr.diagnosis_datetime DESC;
END;
$$ LANGUAGE plpgsql;
/*
SELECT * FROM get_patient_medical_records(1);
*/

-- get_record_evidence (patient view using public.my_evidence)
CREATE OR REPLACE FUNCTION get_record_evidence_my(
    p_medical_record_id INT
)
RETURNS TABLE (
    medical_record_id INT,
    evidence_no INT,
    evidence_type VARCHAR,
    file_path TEXT,
    recorded_at TIMESTAMP
) AS $$
BEGIN
    RETURN QUERY
    SELECT
        e.medical_record_id,
        e.evidence_no,
        e.evidence_type,
        e.file_path,
        e.recorded_at
    FROM public.my_evidence e
    WHERE e.medical_record_id = p_medical_record_id
    ORDER BY e.evidence_no;
END;
$$ LANGUAGE plpgsql;
/*
SELECT * FROM get_record_evidence_my(1);
*/

-- get_record_consents
CREATE OR REPLACE FUNCTION get_record_consents(
    p_medical_record_id INT
)
RETURNS TABLE (
    medical_record_id INT,
    consent_type VARCHAR,
    agreed_by VARCHAR,
    agreed_at TIMESTAMP,
    patient_id INT
) AS $$
BEGIN
    RETURN QUERY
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
END;
$$ LANGUAGE plpgsql;
/*
SELECT * FROM get_record_consents(36);
*/

-- get_patient_profile
CREATE OR REPLACE FUNCTION get_patient_profile(p_id INT)
RETURNS TABLE (
    patient_id INT,
    full_name VARCHAR,
    identity_number VARCHAR,
    date_of_birth DATE,
    contact_phone VARCHAR,
    contact_email VARCHAR,
    emergency_contact_name VARCHAR,
    emergency_contact_phone VARCHAR,
    current_address TEXT,
    current_location GEOMETRY(Point, 4326)
) AS $$
BEGIN
    RETURN QUERY
    SELECT
        p.patient_id,
        p.full_name,
        p.identity_number,
        p.date_of_birth,
        p.contact_phone,
        p.contact_email,
        p.emergency_contact_name,
        p.emergency_contact_phone,
        p.current_address,
        p.current_location
    FROM public.patient p
    WHERE p.patient_id = p_id;
END;
$$ LANGUAGE plpgsql;
/*
SELECT * FROM get_patient_profile(36);
*/

-- update_patient_profile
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

-- get_emergency_locations
CREATE OR REPLACE FUNCTION get_emergency_locations(p_id INT)
RETURNS TABLE (
    patient_id INT,
    location_no INT,
    location GEOMETRY(Point, 4326),
    longitude DOUBLE PRECISION,
    latitude DOUBLE PRECISION,
    emergency_address VARCHAR
) AS $$
BEGIN
    RETURN QUERY
    SELECT
        el.patient_id,
        el.location_no,
        el.location,
        ST_X(el.location) AS longitude,
        ST_Y(el.location) AS latitude,
        el.emergency_address::VARCHAR AS emergency_address
    FROM public.emergency_location el
    WHERE el.patient_id = p_id
    ORDER BY el.location_no;
END;
$$ LANGUAGE plpgsql;
/*
SELECT * FROM get_emergency_locations(1);
*/

-- save_emergency_location
CREATE OR REPLACE FUNCTION save_emergency_location(
    p_id INT,
    p_location_no INT,
    p_location GEOMETRY(Point, 4326),
    p_emergency_address TEXT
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
        location,
        emergency_address
    )
    VALUES (
        p_id,
        p_location_no,
        p_location,
        p_emergency_address
    )
    ON CONFLICT (patient_id, location_no)
    DO UPDATE SET
        location = EXCLUDED.location,
        emergency_address = EXCLUDED.emergency_address;

    RETURN TRUE;
END;
$$ LANGUAGE plpgsql;
/*
SELECT save_emergency_location(
    1,
    1,
    ST_SetSRID(ST_MakePoint(120.9647, 24.8039), 4326),
    'No. 1, Example Road'
);
*/

-- delete_emergency_location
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

-- ============================================================================
-- Doctor Features
-- ============================================================================

-- get_doctor_appointments (fixed operator =< to <=)
CREATE OR REPLACE FUNCTION get_doctor_appointments(
    p_doctorid INT,
    p_start TIMESTAMP,
    p_end TIMESTAMP,
    p_status VARCHAR DEFAULT NULL::VARCHAR
)
RETURNS TABLE (
    appointment_id INT,
    patient_id INT,
    patient_name VARCHAR,
    scheduled_start TIMESTAMP,
    scheduled_end TIMESTAMP,
    priority INT,
    patrol_car_id INT,
    doctor_id INT
) AS $$
BEGIN
    RETURN QUERY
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
      AND a.scheduled_start <= p_end
      AND a.scheduled_end >= p_start
      AND (a.status = p_status OR COALESCE(p_status, '') = '')
    ORDER BY a.scheduled_start;
END;
$$ LANGUAGE plpgsql;
/*
SELECT * FROM get_doctor_appointments(
    32,
    '2026-01-01 00:00:00',
    '2026-12-31 23:59:59'
);
*/

-- get_doctor_patients
CREATE OR REPLACE FUNCTION get_doctor_patients(p_doctorid INT)
RETURNS TABLE (
    patient_id INT,
    full_name VARCHAR,
    date_of_birth DATE,
    contact_phone VARCHAR,
    contact_email VARCHAR
) AS $$
BEGIN
    RETURN QUERY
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
END;
$$ LANGUAGE plpgsql;
/*
SELECT * FROM get_doctor_patients(32);
*/

-- add_patient_condition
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
SELECT add_patient_condition(1, 2);
*/

-- create_patient_treatment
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
SELECT create_patient_treatment(11111, 'abc', true);
*/

-- update_patient_treatment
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
    WHERE t.treatment_id = p_treatment_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Treatment does not exist or doctor is not authorized';
    END IF;

    RETURN TRUE;
END;
$$ LANGUAGE plpgsql;
/*
SELECT update_patient_treatment(482, 'abcd', false);
*/

-- create_medical_record
CREATE OR REPLACE FUNCTION create_medical_record(
    p_doctor_id INT,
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

-- update_medical_record
CREATE OR REPLACE FUNCTION update_medical_record(
    p_doctor_id INT,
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

-- add_record_evidence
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

-- get_record_evidence (full view using public.evidence)
CREATE OR REPLACE FUNCTION get_record_evidence(
    p_medical_record_id INT
)
RETURNS TABLE (
    medical_record_id INT,
    evidence_no INT,
    evidence_type VARCHAR,
    file_path TEXT,
    file_size BIGINT,
    file_hash CHAR(64),
    recorded_at TIMESTAMP,
    stored_at TIMESTAMP,
    retention_end_date DATE
) AS $$
BEGIN
    RETURN QUERY
    SELECT
        e.medical_record_id,
        e.evidence_no,
        e.evidence_type,
        e.file_path,
        e.file_size,
        e.file_hash,
        e.recorded_at,
        e.stored_at,
        e.retention_end_date
    FROM public.evidence e
    WHERE e.medical_record_id = p_medical_record_id
    ORDER BY e.evidence_no;
END;
$$ LANGUAGE plpgsql;
/*
SELECT * FROM get_record_evidence(3);
*/

-- get_doctor_practice
CREATE OR REPLACE FUNCTION get_doctor_practice(p_doctor_id INT)
RETURNS TABLE (
    doctor_id INT,
    doctor_name VARCHAR,
    specialty VARCHAR,
    clinic_id INT,
    clinic_address TEXT,
    clinic_location GEOMETRY(Point, 4326),
    area_id INT,
    geographical_area GEOMETRY
) AS $$
BEGIN
    RETURN QUERY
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
END;
$$ LANGUAGE plpgsql;
/*
SELECT * FROM get_doctor_practice(3);
*/

-- get_doctor_availability
CREATE OR REPLACE FUNCTION get_doctor_availability(
    p_doctor_id INT,
    p_start_date DATE DEFAULT NULL,
    p_end_date DATE DEFAULT NULL
)
RETURNS TABLE (
    doctor_id INT,
    available_day DATE,
    start_hour TIME,
    end_hour TIME,
    availability_type VARCHAR
) AS $$
BEGIN
    RETURN QUERY
    SELECT
        da.doctor_id,
        da.available_day,
        da.start_hour,
        da.end_hour,
        da.availability_type
    FROM public.doctor_availability da
    WHERE da.doctor_id = p_doctor_id
      AND (p_start_date IS NULL OR da.available_day >= p_start_date)
      AND (p_end_date IS NULL OR da.available_day <= p_end_date)
    ORDER BY da.available_day, da.start_hour;
END;
$$ LANGUAGE plpgsql;
/*
SELECT * FROM get_doctor_availability(3, '2026-12-01', '2026-12-31');
*/

-- save_doctor_availability
CREATE OR REPLACE FUNCTION save_doctor_availability(
    p_doctor_id INT,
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
SELECT save_doctor_availability(3, '2026-12-10', '09:00:00', '12:00:00', 'consultation');
*/

-- ============================================================================
-- Dispatch & Patrol Car Features
-- ============================================================================

-- get_appointments
CREATE OR REPLACE FUNCTION get_appointments(
    p_start TIMESTAMP DEFAULT NULL,
    p_end TIMESTAMP DEFAULT NULL,
    p_patient_id INT DEFAULT NULL,
    p_doctor_id INT DEFAULT NULL,
    p_patrol_car_id INT DEFAULT NULL,
    p_area_id INT DEFAULT NULL,
    p_status VARCHAR DEFAULT NULL::VARCHAR
)
RETURNS TABLE (
    appointment_id INT,
    patient_id INT,
    patient_name VARCHAR,
    doctor_id INT,
    doctor_name VARCHAR,
    patrol_car_id INT,
    scheduled_start TIMESTAMP,
    scheduled_end TIMESTAMP,
    priority INT
) AS $$
BEGIN
    RETURN QUERY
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
        AND (COALESCE(p_status, '') = '' OR a.status = p_status)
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
END;
$$ LANGUAGE plpgsql;
/*
SELECT * FROM get_appointments('2026-12-01 00:00:00', '2026-12-31 23:59:59');
*/

-- get_patrol_car_status
CREATE OR REPLACE FUNCTION get_patrol_car_status(
    p_patrol_car_id INT DEFAULT NULL
)
RETURNS TABLE (
    patrol_car_id INT,
    is_available BOOLEAN,
    current_location GEOMETRY(Point, 4326),
    longitude DOUBLE PRECISION,
    latitude DOUBLE PRECISION
) AS $$
BEGIN
    RETURN QUERY
    SELECT
        pc.patrol_car_id,
        pc.is_available,
        pc.current_location,
        ST_X(pc.current_location) AS longitude,
        ST_Y(pc.current_location) AS latitude
    FROM public.patrol_car pc
    WHERE p_patrol_car_id IS NULL
       OR pc.patrol_car_id = p_patrol_car_id
    ORDER BY pc.patrol_car_id;
END;
$$ LANGUAGE plpgsql;
/*
SELECT * FROM get_patrol_car_status(1);
*/

-- update_patrol_car_status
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

-- get_patrol_car_crew
CREATE OR REPLACE FUNCTION get_patrol_car_crew(
    p_patrol_car_id INT
)
RETURNS TABLE (
    crew_member_id INT,
    full_name VARCHAR,
    is_available BOOLEAN,
    patrol_car_id INT
) AS $$
BEGIN
    RETURN QUERY
    SELECT
        cm.crew_member_id,
        cm.full_name,
        cm.is_available,
        cm.patrol_car_id
    FROM public.crew_member cm
    WHERE cm.patrol_car_id = p_patrol_car_id
    ORDER BY cm.crew_member_id;
END;
$$ LANGUAGE plpgsql;
/*
SELECT * FROM get_patrol_car_crew(1);
*/

-- update_crew_availability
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

-- get_patrol_car_equipment
CREATE OR REPLACE FUNCTION get_patrol_car_equipment(
    p_patrol_car_id INT
)
RETURNS TABLE (
    equipment_id INT,
    equipment_name VARCHAR,
    equipment_type VARCHAR,
    is_available BOOLEAN
) AS $$
BEGIN
    RETURN QUERY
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
END;
$$ LANGUAGE plpgsql;
/*
SELECT * FROM get_patrol_car_equipment(1);
*/

-- update_equipment_status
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

-- get_patrol_car_schedule
CREATE OR REPLACE FUNCTION get_patrol_car_schedule(
    p_patrol_car_id INT,
    p_start_date DATE DEFAULT NULL,
    p_end_date DATE DEFAULT NULL
)
RETURNS TABLE (
    patrol_car_id INT,
    operation_day DATE,
    hours_available NUMERIC(4,1)
) AS $$
BEGIN
    RETURN QUERY
    SELECT
        os.patrol_car_id,
        os.operation_day,
        os.hours_available
    FROM public.operating_schedule os
    WHERE os.patrol_car_id = p_patrol_car_id
      AND (p_start_date IS NULL OR os.operation_day >= p_start_date)
      AND (p_end_date IS NULL OR os.operation_day <= p_end_date)
    ORDER BY os.operation_day;
END;
$$ LANGUAGE plpgsql;
/*
SELECT * FROM get_patrol_car_schedule(1);
*/

-- save_patrol_car_schedule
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

-- get_patrol_car_coverage
CREATE OR REPLACE FUNCTION get_patrol_car_coverage(
    p_patrol_car_id INT,
    p_operation_day DATE DEFAULT NULL
)
RETURNS TABLE (
    patrol_car_id INT,
    operation_day DATE,
    area_id INT,
    start_hour TIME,
    end_hour TIME,
    geographical_area GEOMETRY
) AS $$
BEGIN
    RETURN QUERY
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
END;
$$ LANGUAGE plpgsql;
/*
SELECT * FROM get_patrol_car_coverage(1);
*/

-- save_patrol_car_coverage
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

-- get_dispatch_candidates
CREATE OR REPLACE FUNCTION get_dispatch_candidates(
    p_operation_day DATE,
    p_area_id INT,
    p_patrol_car_id INT
)
RETURNS TABLE (
    appointment_id INT,
    patient_id INT,
    patient_name VARCHAR,
    current_location GEOMETRY(Point, 4326),
    doctor_id INT,
    doctor_name VARCHAR,
    scheduled_start TIMESTAMP,
    scheduled_end TIMESTAMP,
    priority INT,
    patrol_car_id INT
) AS $$
BEGIN
    RETURN QUERY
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
END;
$$ LANGUAGE plpgsql;
/*
SELECT * FROM get_dispatch_candidates('2026-12-10', 2, 1);
*/

-- get_traffic_conditions
CREATE OR REPLACE FUNCTION get_traffic_conditions(
    p_start TIMESTAMP DEFAULT NULL,
    p_end TIMESTAMP DEFAULT NULL,
    p_condition_type VARCHAR DEFAULT NULL
)
RETURNS TABLE (
    condition_id INT,
    condition_type VARCHAR,
    road_section GEOMETRY(LineString, 4326),
    travel_time INTERVAL,
    start_time TIMESTAMP,
    end_time TIMESTAMP
) AS $$
BEGIN
    RETURN QUERY
    SELECT
        tc.condition_id,
        tc.condition_type,
        tc.road_section,
        tc.travel_time,
        tc.start_time,
        tc.end_time
    FROM public.traffic_condition tc
    WHERE (
        p_start IS NULL
        OR tc.end_time IS NULL
        OR tc.end_time > p_start
    )
      AND (
        p_end IS NULL
        OR tc.start_time < p_end
    )
      AND (
        p_condition_type IS NULL
        OR tc.condition_type = p_condition_type
    )
    ORDER BY tc.start_time DESC;
END;
$$ LANGUAGE plpgsql;
/*
SELECT * FROM get_traffic_conditions('2026-11-01');
*/

-- save_traffic_condition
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
    NULL,
    1
);
*/

-- ============================================================================
-- Audit / Evidence Access Logs
-- ============================================================================

-- get_evidence_access_log
CREATE OR REPLACE FUNCTION get_evidence_access_log(
    p_medical_record_id INT,
    p_evidence_no INT DEFAULT NULL
)
RETURNS TABLE (
    medical_record_id INT,
    log_no INT,
    evidence_no INT,
    access_type VARCHAR,
    accessed_at TIMESTAMP,
    user_id INT,
    username VARCHAR,
    user_role VARCHAR
) AS $$
BEGIN
    RETURN QUERY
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
END;
$$ LANGUAGE plpgsql;
/*
SELECT * FROM get_evidence_access_log(1);
*/

-- log_evidence_access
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
SELECT log_evidence_access(1, 'viewed', 1, NULL);
*/