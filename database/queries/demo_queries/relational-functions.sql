-- ============================================================================
-- Careway demo flow functions: RELATIONAL
-- Requires the Careway schema, including appointment.status VARCHAR.
-- Install after schema/migrations. Status values follow basic.sql conventions:
-- init, scheduled, cancelled, completed (lowercase).
-- Apply database/migrations/005-careway-workflows.sql before installing these
-- functions. The caller must enforce role and record ownership authorization;
-- passing an ID to a SQL function is not itself an authorization check.
--
-- Doctor incident simulation:
--   DELETE FROM doctor_availability
--   WHERE doctor_id = 1 AND available_day = DATE '2027-01-14'
--     AND start_hour = TIME '14:00';
--
-- Car incident simulation:
--   DELETE FROM covers
--   WHERE patrol_car_id = 2 AND operation_day = DATE '2027-01-14'
--     AND area_id = 12;
--
-- These deletions intentionally remove the relevant availability/coverage row.
-- The reason ("sudden illness", "mechanical failure") is a demo/UI explanation;
-- the current schema has no incident-reason field for these two cases.
-- ============================================================================

-- 1. Appointment detail for manager dashboard.
CREATE OR REPLACE FUNCTION public.get_appointment_overview(p_appointment_id INTEGER)
RETURNS TABLE (
    appointment_id INTEGER,
    scheduled_start TIMESTAMP,
    scheduled_end TIMESTAMP,
    priority INTEGER,
    status VARCHAR,
    patient_id INTEGER,
    patient_name VARCHAR,
    patient_address TEXT,
    symptoms TEXT,
    doctor_id INTEGER,
    doctor_name VARCHAR,
    clinic_id INTEGER,
    clinic_address TEXT,
    patrol_car_id INTEGER,
    crew_member_id INTEGER,
    crew_member_name VARCHAR
)
LANGUAGE sql STABLE
AS $$
    SELECT a.appointment_id, a.scheduled_start, a.scheduled_end, a.priority,
           a.status, p.patient_id, p.full_name,
           COALESCE(a.pickup_address, p.current_address),
           COALESCE(a.request_symptoms, mr.symptoms),
           d.doctor_id, d.full_name, c.clinic_id, c.clinic_address,
           pc.patrol_car_id, cm.crew_member_id, cm.full_name
    FROM public.appointment a
    JOIN public.patient p ON p.patient_id = a.patient_id
    LEFT JOIN public.doctor d ON d.doctor_id = a.doctor_id
    LEFT JOIN public.clinic c ON c.clinic_id = d.clinic_id
    LEFT JOIN public.patrol_car pc ON pc.patrol_car_id = a.patrol_car_id
    LEFT JOIN LATERAL (
        SELECT x.crew_member_id, x.full_name
        FROM public.crew_member x
        WHERE x.patrol_car_id = pc.patrol_car_id AND x.is_available
        ORDER BY x.crew_member_id LIMIT 1
    ) cm ON TRUE
    LEFT JOIN LATERAL (
        SELECT m.symptoms
        FROM public.medical_record m
        WHERE m.patient_id = a.patient_id
          AND m.diagnosis_datetime >= a.scheduled_start
          AND m.diagnosis_datetime < a.scheduled_end
        ORDER BY m.diagnosis_datetime DESC LIMIT 1
    ) mr ON TRUE
    WHERE a.appointment_id = p_appointment_id;
$$;

-- A patient request stores symptoms and the requested pickup independently of
-- the patient's profile location. Priority remains Manager-controlled.
CREATE OR REPLACE FUNCTION public.create_patient_appointment_request(
    p_patient_id INTEGER,
    p_symptoms TEXT,
    p_pickup_address TEXT,
    p_pickup_location GEOMETRY(Point, 4326),
    p_requested_start TIMESTAMP,
    p_requested_end TIMESTAMP,
    p_submission_key UUID,
    p_appointment_type VARCHAR(30)
)
RETURNS INTEGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_appointment_id INTEGER;
BEGIN
    IF p_patient_id IS NULL THEN
        RAISE EXCEPTION 'Patient is required';
    END IF;
    IF p_submission_key IS NULL THEN
        RAISE EXCEPTION 'An idempotency key is required for request submission';
    END IF;
    IF p_appointment_type IS NULL
       OR p_appointment_type NOT IN ('Online consultation', 'Clinic pickup') THEN
        RAISE EXCEPTION 'Appointment type must be Online consultation or Clinic pickup';
    END IF;
    IF p_symptoms IS NULL OR btrim(p_symptoms) = '' THEN
        RAISE EXCEPTION 'Symptoms are required';
    END IF;
    IF p_pickup_address IS NULL OR btrim(p_pickup_address) = '' THEN
        RAISE EXCEPTION 'Pickup address is required';
    END IF;
    IF p_pickup_location IS NULL OR ST_IsEmpty(p_pickup_location)
       OR ST_SRID(p_pickup_location) <> 4326 THEN
        RAISE EXCEPTION 'A pickup location with SRID 4326 is required';
    END IF;
    IF p_requested_start IS NULL OR p_requested_end IS NULL
       OR p_requested_end <= p_requested_start
       OR p_requested_start::DATE <> p_requested_end::DATE THEN
        RAISE EXCEPTION 'Requested slot must have a positive duration within one date';
    END IF;

    SELECT a.appointment_id INTO v_appointment_id
    FROM public.appointment a
    WHERE a.request_submission_key = p_submission_key
      AND a.patient_id = p_patient_id
      AND a.request_symptoms = btrim(p_symptoms)
      AND a.pickup_address = btrim(p_pickup_address)
      AND ST_Equals(a.pickup_location, p_pickup_location)
      AND a.scheduled_start = p_requested_start
      AND a.scheduled_end = p_requested_end
      AND a.appointment_type = p_appointment_type;

    IF FOUND THEN
        RETURN v_appointment_id;
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.appointment a
        WHERE a.request_submission_key = p_submission_key
    ) THEN
        RAISE EXCEPTION 'Request submission key was already used for a different request';
    END IF;

    INSERT INTO public.appointment (
        patient_id, scheduled_start, scheduled_end, request_symptoms,
        pickup_address, pickup_location, request_submission_key, appointment_type, status
    )
    VALUES (
        p_patient_id, p_requested_start, p_requested_end, btrim(p_symptoms),
        btrim(p_pickup_address), p_pickup_location, p_submission_key, p_appointment_type, 'init'
    )
    RETURNING appointment_id INTO v_appointment_id;

    RETURN v_appointment_id;
EXCEPTION
    WHEN unique_violation THEN
        SELECT a.appointment_id INTO v_appointment_id
        FROM public.appointment a
        WHERE a.request_submission_key = p_submission_key
          AND a.patient_id = p_patient_id
          AND a.request_symptoms = btrim(p_symptoms)
          AND a.pickup_address = btrim(p_pickup_address)
          AND ST_Equals(a.pickup_location, p_pickup_location)
          AND a.scheduled_start = p_requested_start
          AND a.scheduled_end = p_requested_end
          AND a.appointment_type = p_appointment_type;
        IF FOUND THEN
            RETURN v_appointment_id;
        END IF;
        RAISE EXCEPTION 'Request submission key is already associated with another patient';
END;
$$;

-- Read-only patient view; callers must scope p_patient_id to the authenticated
-- patient in the application/server authorization layer.
CREATE OR REPLACE FUNCTION public.get_patient_appointments(p_patient_id INTEGER)
RETURNS TABLE (
    appointment_id INTEGER,
    status VARCHAR,
    priority INTEGER,
    requested_start TIMESTAMP,
    requested_end TIMESTAMP,
    symptoms TEXT,
    pickup_address TEXT,
    pickup_location_geojson TEXT,
    doctor_id INTEGER,
    doctor_name VARCHAR,
    clinic_id INTEGER,
    clinic_address TEXT,
    patrol_car_id INTEGER
)
LANGUAGE sql STABLE
AS $$
    SELECT a.appointment_id, a.status, a.priority, a.scheduled_start,
           a.scheduled_end, a.request_symptoms, a.pickup_address,
           ST_AsGeoJSON(a.pickup_location), d.doctor_id, d.full_name,
           c.clinic_id, c.clinic_address, a.patrol_car_id
    FROM public.appointment a
    LEFT JOIN public.doctor d ON d.doctor_id = a.doctor_id
    LEFT JOIN public.clinic c ON c.clinic_id = d.clinic_id
    WHERE a.patient_id = p_patient_id
    ORDER BY a.scheduled_start DESC, a.appointment_id DESC;
$$;

-- Manager queue including unassigned requests.
CREATE OR REPLACE FUNCTION public.get_manager_appointments_for_period(
    p_from TIMESTAMP,
    p_to TIMESTAMP,
    p_status VARCHAR DEFAULT NULL
)
RETURNS TABLE (
    appointment_id INTEGER,
    scheduled_start TIMESTAMP,
    scheduled_end TIMESTAMP,
    priority INTEGER,
    status VARCHAR,
    patient_id INTEGER,
    patient_name VARCHAR,
    symptoms TEXT,
    pickup_address TEXT,
    pickup_location_geojson TEXT,
    doctor_id INTEGER,
    doctor_name VARCHAR,
    clinic_id INTEGER,
    patrol_car_id INTEGER
)
LANGUAGE sql STABLE
AS $$
    SELECT a.appointment_id, a.scheduled_start, a.scheduled_end, a.priority,
           a.status, p.patient_id, p.full_name, a.request_symptoms,
           COALESCE(a.pickup_address, p.current_address),
           ST_AsGeoJSON(COALESCE(a.pickup_location, p.current_location)),
           d.doctor_id, d.full_name, c.clinic_id, a.patrol_car_id
    FROM public.appointment a
    JOIN public.patient p ON p.patient_id = a.patient_id
    LEFT JOIN public.doctor d ON d.doctor_id = a.doctor_id
    LEFT JOIN public.clinic c ON c.clinic_id = d.clinic_id
    WHERE a.scheduled_start < p_to
      AND a.scheduled_end > p_from
      AND (p_status IS NULL OR a.status = p_status)
    ORDER BY a.scheduled_start, a.priority DESC, a.appointment_id;
$$;

CREATE OR REPLACE FUNCTION public.set_appointment_priority(
    p_appointment_id INTEGER,
    p_priority INTEGER
)
RETURNS BOOLEAN
LANGUAGE plpgsql
AS $$
BEGIN
    IF p_priority IS NULL OR p_priority NOT BETWEEN 1 AND 5 THEN
        RAISE EXCEPTION 'Priority must be between 1 and 5';
    END IF;

    UPDATE public.appointment
    SET priority = p_priority
    WHERE appointment_id = p_appointment_id
      AND status NOT IN ('cancelled', 'completed');
    RETURN FOUND;
END;
$$;

-- 2. Manager dashboard appointments in a time window, optionally filtered by status.
CREATE OR REPLACE FUNCTION public.get_appointments_for_period(
    p_from TIMESTAMP,
    p_to TIMESTAMP,
    p_status VARCHAR DEFAULT NULL
)
RETURNS TABLE (
    appointment_id INTEGER,
    scheduled_start TIMESTAMP,
    scheduled_end TIMESTAMP,
    priority INTEGER,
    status VARCHAR,
    patient_id INTEGER,
    patient_name VARCHAR,
    doctor_id INTEGER,
    doctor_name VARCHAR,
    patrol_car_id INTEGER
)
LANGUAGE sql STABLE
AS $$
    SELECT a.appointment_id, a.scheduled_start, a.scheduled_end, a.priority,
           a.status, p.patient_id, p.full_name, d.doctor_id, d.full_name,
           a.patrol_car_id
    FROM public.appointment a
    JOIN public.patient p ON p.patient_id = a.patient_id
    LEFT JOIN public.doctor d ON d.doctor_id = a.doctor_id
    WHERE a.scheduled_start < p_to
      AND a.scheduled_end > p_from
      AND (p_status IS NULL OR a.status = p_status)
    ORDER BY a.scheduled_start, a.priority DESC, a.appointment_id;
$$;

-- Appointment list for a doctor's workspace. The application must scope the
-- doctor ID to the authenticated account before calling this function.
CREATE OR REPLACE FUNCTION public.get_doctor_appointments(
    p_doctor_id INTEGER,
    p_from TIMESTAMP DEFAULT NULL,
    p_to TIMESTAMP DEFAULT NULL
)
RETURNS TABLE (
    appointment_id INTEGER,
    scheduled_start TIMESTAMP,
    scheduled_end TIMESTAMP,
    status VARCHAR,
    priority INTEGER,
    patient_id INTEGER,
    patient_name VARCHAR,
    symptoms TEXT,
    pickup_address TEXT,
    clinic_id INTEGER,
    clinic_address TEXT,
    patrol_car_id INTEGER
)
LANGUAGE sql STABLE
AS $$
    SELECT a.appointment_id, a.scheduled_start, a.scheduled_end, a.status,
           a.priority, p.patient_id, p.full_name, a.request_symptoms,
           COALESCE(a.pickup_address, p.current_address),
           c.clinic_id, c.clinic_address, a.patrol_car_id
    FROM public.appointment a
    JOIN public.patient p ON p.patient_id = a.patient_id
    JOIN public.doctor d ON d.doctor_id = a.doctor_id
    LEFT JOIN public.clinic c ON c.clinic_id = d.clinic_id
    WHERE a.doctor_id = p_doctor_id
      AND (p_from IS NULL OR a.scheduled_end > p_from)
      AND (p_to IS NULL OR a.scheduled_start < p_to)
    ORDER BY a.scheduled_start, a.appointment_id;
$$;

-- 3. Validate a doctor's complete slot. Deleting the relevant availability row
--    makes this return FALSE for that slot without disabling other dates.
CREATE OR REPLACE FUNCTION public.is_doctor_available_for_slot(
    p_doctor_id INTEGER,
    p_start TIMESTAMP,
    p_end TIMESTAMP,
    p_exclude_appointment_id INTEGER DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE sql STABLE
AS $$
    SELECT COALESCE((
        SELECT d.is_available
           AND EXISTS (
               SELECT 1 FROM public.doctor_availability da
               WHERE da.doctor_id = d.doctor_id
                 AND da.available_day = p_start::DATE
                 AND da.start_hour <= p_start::TIME
                 AND da.end_hour >= p_end::TIME
                 AND da.availability_type = 'consultation'
           )
           AND NOT EXISTS (
               SELECT 1 FROM public.appointment a
               WHERE a.doctor_id = d.doctor_id
                 AND a.appointment_id IS DISTINCT FROM p_exclude_appointment_id
                 AND a.status NOT IN ('cancelled', 'completed')
                 AND a.scheduled_start < p_end
                 AND a.scheduled_end > p_start
           )
        FROM public.doctor d
        WHERE d.doctor_id = p_doctor_id
          AND p_end > p_start
          AND p_start::DATE = p_end::DATE
    ), FALSE);
$$;

-- Eligible doctor suggestions for a request, using its pickup service area,
-- requested slot, doctor availability, and appointment conflicts.
CREATE OR REPLACE FUNCTION public.find_doctors_for_appointment(
    p_appointment_id INTEGER
)
RETURNS TABLE (
    doctor_id INTEGER,
    doctor_name VARCHAR,
    clinic_id INTEGER,
    clinic_address TEXT,
    area_id INTEGER
)
LANGUAGE sql STABLE
AS $$
    SELECT d.doctor_id, d.full_name, c.clinic_id, c.clinic_address, ar.area_id
    FROM public.appointment a
    JOIN public.patient p ON p.patient_id = a.patient_id
    JOIN public.area ar
      ON ST_Covers(ar.geographical_area, COALESCE(a.pickup_location, p.current_location))
    JOIN public.practices_in pi ON pi.area_id = ar.area_id
    JOIN public.doctor d ON d.doctor_id = pi.doctor_id
    JOIN public.clinic c ON c.clinic_id = d.clinic_id
    WHERE a.appointment_id = p_appointment_id
      AND a.status NOT IN ('cancelled', 'completed')
      AND public.is_doctor_available_for_slot(
          d.doctor_id, a.scheduled_start, a.scheduled_end, a.appointment_id
      )
    ORDER BY d.doctor_id;
$$;

-- 4. Validate a car for the patient's service area and complete appointment slot.
--    Deleting its covers row makes it ineligible for that area/date.
CREATE OR REPLACE FUNCTION public.is_patrol_car_available_for_slot(
    p_patrol_car_id INTEGER,
    p_area_id INTEGER,
    p_start TIMESTAMP,
    p_end TIMESTAMP,
    p_exclude_appointment_id INTEGER DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE sql STABLE
AS $$
    SELECT COALESCE((
        SELECT pc.is_available
           AND EXISTS (
               SELECT 1
               FROM public.operating_schedule os
               JOIN public.covers cv
                 ON cv.patrol_car_id = os.patrol_car_id
                AND cv.operation_day = os.operation_day
               WHERE os.patrol_car_id = pc.patrol_car_id
                 AND os.operation_day = p_start::DATE
                 AND cv.area_id = p_area_id
                 AND cv.start_hour <= p_start::TIME
                 AND cv.end_hour >= p_end::TIME
           )
           AND EXISTS (
               SELECT 1 FROM public.crew_member cm
               WHERE cm.patrol_car_id = pc.patrol_car_id
                 AND cm.is_available
           )
           AND NOT EXISTS (
               SELECT 1 FROM public.appointment a
               WHERE a.patrol_car_id = pc.patrol_car_id
                 AND a.appointment_id IS DISTINCT FROM p_exclude_appointment_id
                 AND a.status NOT IN ('cancelled', 'completed')
                 AND a.scheduled_start < p_end
                 AND a.scheduled_end > p_start
           )
        FROM public.patrol_car pc
        WHERE pc.patrol_car_id = p_patrol_car_id
          AND p_end > p_start
          AND p_start::DATE = p_end::DATE
    ), FALSE);
$$;

-- 5. Create a scheduled appointment after the manager has selected a doctor.
--    The base schema requires doctor_id, so it cannot store a truly unassigned
--    patient request. Use status='init' if your UI uses that pre-confirmation state.
CREATE OR REPLACE FUNCTION public.create_demo_appointment(
    p_patient_id INTEGER,
    p_doctor_id INTEGER,
    p_start TIMESTAMP,
    p_end TIMESTAMP,
    p_priority INTEGER,
    p_patrol_car_id INTEGER DEFAULT NULL,
    p_initial_status VARCHAR DEFAULT 'scheduled'
)
RETURNS INTEGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_appointment_id INTEGER;
    v_area_id INTEGER;
BEGIN
    IF p_end <= p_start OR p_start::DATE <> p_end::DATE THEN
        RAISE EXCEPTION 'Appointment must have a positive duration within one date';
    END IF;
    IF p_priority NOT BETWEEN 1 AND 5 THEN
        RAISE EXCEPTION 'Priority must be between 1 and 5';
    END IF;
    IF p_initial_status NOT IN ('init', 'scheduled') THEN
        RAISE EXCEPTION 'Initial status must be init or scheduled';
    END IF;
    IF NOT public.is_doctor_available_for_slot(p_doctor_id, p_start, p_end) THEN
        RAISE EXCEPTION 'Doctor % is not available for % to %', p_doctor_id, p_start, p_end;
    END IF;

    IF p_patrol_car_id IS NOT NULL THEN
        SELECT a.area_id INTO v_area_id
        FROM public.patient p
        JOIN public.area a ON ST_Covers(a.geographical_area, p.current_location)
        WHERE p.patient_id = p_patient_id
        ORDER BY a.area_id LIMIT 1;

        IF v_area_id IS NULL OR NOT public.is_patrol_car_available_for_slot(
            p_patrol_car_id, v_area_id, p_start, p_end
        ) THEN
            RAISE EXCEPTION 'Patrol car % is not available for the patient area and slot',
                p_patrol_car_id;
        END IF;
    END IF;

    INSERT INTO public.appointment (
        patient_id, doctor_id, patrol_car_id,
        scheduled_start, scheduled_end, priority, status
    )
    VALUES (
        p_patient_id, p_doctor_id, p_patrol_car_id,
        p_start, p_end, p_priority, p_initial_status
    )
    RETURNING appointment_id INTO v_appointment_id;

    RETURN v_appointment_id;
EXCEPTION
    WHEN exclusion_violation THEN
        RAISE EXCEPTION 'Scheduling conflict: patient, doctor or patrol car is already booked';
END;
$$;

-- 6. Manager-approved doctor/car replacement. Pass NULL for a dimension not changed.
CREATE OR REPLACE FUNCTION public.reassign_appointment(
    p_appointment_id INTEGER,
    p_new_doctor_id INTEGER DEFAULT NULL,
    p_new_patrol_car_id INTEGER DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
AS $$
DECLARE
    v_start TIMESTAMP;
    v_end TIMESTAMP;
    v_patient_id INTEGER;
    v_current_doctor_id INTEGER;
    v_current_car_id INTEGER;
    v_area_id INTEGER;
BEGIN
    SELECT a.scheduled_start, a.scheduled_end, a.patient_id,
           a.doctor_id, a.patrol_car_id
    INTO v_start, v_end, v_patient_id, v_current_doctor_id, v_current_car_id
    FROM public.appointment a
    WHERE a.appointment_id = p_appointment_id
      AND a.status NOT IN ('cancelled', 'completed')
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Appointment % does not exist or is not active', p_appointment_id;
    END IF;

    IF p_new_doctor_id IS NOT NULL
       AND p_new_doctor_id <> v_current_doctor_id
       AND NOT public.is_doctor_available_for_slot(
           p_new_doctor_id, v_start, v_end, p_appointment_id
       ) THEN
        RAISE EXCEPTION 'Replacement doctor % is not available', p_new_doctor_id;
    END IF;

    IF p_new_doctor_id IS NOT NULL
       AND p_new_doctor_id IS DISTINCT FROM v_current_doctor_id
       AND NOT EXISTS (
           SELECT 1
           FROM public.appointment a
           JOIN public.patient p ON p.patient_id = a.patient_id
           JOIN public.area ar
             ON ST_Covers(
                 ar.geographical_area,
                 COALESCE(a.pickup_location, p.current_location)
             )
           JOIN public.practices_in pi
             ON pi.area_id = ar.area_id AND pi.doctor_id = p_new_doctor_id
           WHERE a.appointment_id = p_appointment_id
       ) THEN
        RAISE EXCEPTION 'Replacement doctor % does not practice in the pickup service area',
            p_new_doctor_id;
    END IF;

    IF p_new_patrol_car_id IS NOT NULL
       AND p_new_patrol_car_id IS DISTINCT FROM v_current_car_id THEN
        SELECT a.area_id INTO v_area_id
        FROM public.appointment ap
        JOIN public.patient p ON p.patient_id = ap.patient_id
        JOIN public.area a
          ON ST_Covers(a.geographical_area, COALESCE(ap.pickup_location, p.current_location))
        WHERE ap.appointment_id = p_appointment_id
        ORDER BY a.area_id LIMIT 1;

        IF v_area_id IS NULL OR NOT public.is_patrol_car_available_for_slot(
            p_new_patrol_car_id, v_area_id, v_start, v_end, p_appointment_id
        ) THEN
            RAISE EXCEPTION 'Replacement patrol car % is not available', p_new_patrol_car_id;
        END IF;
    END IF;

    UPDATE public.appointment
    SET doctor_id = COALESCE(p_new_doctor_id, doctor_id),
        patrol_car_id = COALESCE(p_new_patrol_car_id, patrol_car_id),
        status = CASE
            WHEN COALESCE(p_new_doctor_id, doctor_id) IS NOT NULL
             AND (
                 appointment_type <> 'Clinic pickup'
                 OR COALESCE(p_new_patrol_car_id, patrol_car_id) IS NOT NULL
             )
            THEN 'scheduled'
            ELSE status
        END
    WHERE appointment_id = p_appointment_id;

    IF (p_new_doctor_id IS NOT NULL
        AND p_new_doctor_id IS DISTINCT FROM v_current_doctor_id)
       OR (p_new_patrol_car_id IS NOT NULL
           AND p_new_patrol_car_id IS DISTINCT FROM v_current_car_id) THEN
        INSERT INTO public.appointment_assignment_history (
            appointment_id, previous_doctor_id, new_doctor_id,
            previous_patrol_car_id, new_patrol_car_id
        )
        VALUES (
            p_appointment_id, v_current_doctor_id,
            COALESCE(p_new_doctor_id, v_current_doctor_id),
            v_current_car_id, COALESCE(p_new_patrol_car_id, v_current_car_id)
        );

        UPDATE public.appointment_route_plan
        SET status = CASE WHEN status = 'approved' THEN 'superseded' ELSE 'rejected' END
        WHERE appointment_id = p_appointment_id
          AND status IN ('approved', 'proposed');
    END IF;
EXCEPTION
    WHEN exclusion_violation THEN
        RAISE EXCEPTION 'Reassignment conflicts with another appointment';
END;
$$;

CREATE OR REPLACE FUNCTION public.get_appointment_assignment_history(
    p_appointment_id INTEGER
)
RETURNS TABLE (
    assignment_change_id INTEGER,
    previous_doctor_id INTEGER,
    previous_doctor_name VARCHAR,
    new_doctor_id INTEGER,
    new_doctor_name VARCHAR,
    previous_patrol_car_id INTEGER,
    new_patrol_car_id INTEGER,
    changed_at TIMESTAMP
)
LANGUAGE sql STABLE
AS $$
    SELECT h.assignment_change_id,
           h.previous_doctor_id, old_doctor.full_name,
           h.new_doctor_id, new_doctor.full_name,
           h.previous_patrol_car_id, h.new_patrol_car_id, h.changed_at
    FROM public.appointment_assignment_history h
    LEFT JOIN public.doctor old_doctor
      ON old_doctor.doctor_id = h.previous_doctor_id
    LEFT JOIN public.doctor new_doctor
      ON new_doctor.doctor_id = h.new_doctor_id
    WHERE h.appointment_id = p_appointment_id
    ORDER BY h.changed_at, h.assignment_change_id;
$$;

-- Appointments for which a doctor has lost coverage of the slot.
CREATE OR REPLACE FUNCTION public.get_appointments_affected_by_doctor(
    p_doctor_id INTEGER,
    p_day DATE
)
RETURNS TABLE (
    appointment_id INTEGER,
    patient_id INTEGER,
    patient_name VARCHAR,
    scheduled_start TIMESTAMP,
    scheduled_end TIMESTAMP,
    status VARCHAR,
    pickup_address TEXT
)
LANGUAGE sql STABLE
AS $$
    SELECT a.appointment_id, p.patient_id, p.full_name,
           a.scheduled_start, a.scheduled_end, a.status,
           COALESCE(a.pickup_address, p.current_address)
    FROM public.appointment a
    JOIN public.patient p ON p.patient_id = a.patient_id
    WHERE a.doctor_id = p_doctor_id
      AND a.scheduled_start::DATE = p_day
      AND a.status NOT IN ('cancelled', 'completed')
      AND (
          NOT EXISTS (
              SELECT 1 FROM public.doctor d
              WHERE d.doctor_id = p_doctor_id AND d.is_available
          )
          OR NOT EXISTS (
              SELECT 1 FROM public.doctor_availability da
              WHERE da.doctor_id = p_doctor_id
                AND da.available_day = p_day
                AND da.start_hour <= a.scheduled_start::TIME
                AND da.end_hour >= a.scheduled_end::TIME
                AND da.availability_type = 'consultation'
          )
      )
    ORDER BY a.scheduled_start, a.appointment_id;
$$;

-- 7. Remove one doctor's availability session (e.g. Dr Chen, Jan 14, 14:00).
--    This function deliberately deletes only the exact matching session row.
CREATE OR REPLACE FUNCTION public.remove_doctor_availability_slot(
    p_doctor_id INTEGER,
    p_day DATE,
    p_start_hour TIME
)
RETURNS BOOLEAN
LANGUAGE plpgsql
AS $$
BEGIN
    DELETE FROM public.doctor_availability
    WHERE doctor_id = p_doctor_id
      AND available_day = p_day
      AND start_hour = p_start_hour;
    RETURN FOUND;
END;
$$;

-- Appointments for which the assigned car is unavailable or no longer covers
-- the pickup area during the entire appointment slot.
CREATE OR REPLACE FUNCTION public.get_appointments_affected_by_patrol_car(
    p_patrol_car_id INTEGER,
    p_day DATE
)
RETURNS TABLE (
    appointment_id INTEGER,
    patient_id INTEGER,
    patient_name VARCHAR,
    scheduled_start TIMESTAMP,
    scheduled_end TIMESTAMP,
    status VARCHAR,
    pickup_address TEXT,
    area_id INTEGER
)
LANGUAGE sql STABLE
AS $$
    SELECT a.appointment_id, p.patient_id, p.full_name,
           a.scheduled_start, a.scheduled_end, a.status,
           COALESCE(a.pickup_address, p.current_address), ar.area_id
    FROM public.appointment a
    JOIN public.patient p ON p.patient_id = a.patient_id
    LEFT JOIN LATERAL (
        SELECT x.area_id
        FROM public.area x
        WHERE ST_Covers(
            x.geographical_area,
            COALESCE(a.pickup_location, p.current_location)
        )
        ORDER BY x.area_id
        LIMIT 1
    ) ar ON TRUE
    WHERE a.patrol_car_id = p_patrol_car_id
      AND a.scheduled_start::DATE = p_day
      AND a.status NOT IN ('cancelled', 'completed')
      AND (
          NOT EXISTS (
              SELECT 1 FROM public.patrol_car pc
              WHERE pc.patrol_car_id = p_patrol_car_id AND pc.is_available
          )
          OR ar.area_id IS NULL
          OR NOT public.is_patrol_car_available_for_slot(
              p_patrol_car_id, ar.area_id, a.scheduled_start, a.scheduled_end,
              a.appointment_id
          )
      )
    ORDER BY a.scheduled_start, a.appointment_id;
$$;

-- 8. Remove a car's coverage for one area/date (e.g. Car 302, Area 12, Jan 14).
CREATE OR REPLACE FUNCTION public.remove_car_area_coverage(
    p_patrol_car_id INTEGER,
    p_day DATE,
    p_area_id INTEGER
)
RETURNS BOOLEAN
LANGUAGE plpgsql
AS $$
BEGIN
    DELETE FROM public.covers
    WHERE patrol_car_id = p_patrol_car_id
      AND operation_day = p_day
      AND area_id = p_area_id;
    RETURN FOUND;
END;
$$;

-- Complete a consultation only for the doctor assigned to this appointment.
CREATE OR REPLACE FUNCTION public.complete_appointment_consultation(
    p_appointment_id INTEGER,
    p_diagnosis TEXT,
    p_symptoms TEXT,
    p_treatment_provided TEXT,
    p_diagnosis_datetime TIMESTAMP,
    p_is_remote BOOLEAN DEFAULT FALSE,
    p_patient_verified_at TIMESTAMP DEFAULT NULL,
    p_doctor_signed_at TIMESTAMP DEFAULT NULL
)
RETURNS INTEGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_patient_id INTEGER;
    v_doctor_id INTEGER;
    v_start TIMESTAMP;
    v_end TIMESTAMP;
    v_record_id INTEGER;
BEGIN
    SELECT a.patient_id, a.doctor_id, a.scheduled_start, a.scheduled_end
    INTO v_patient_id, v_doctor_id, v_start, v_end
    FROM public.appointment a
    WHERE a.appointment_id = p_appointment_id
      AND a.status = 'scheduled'
    FOR UPDATE;

    IF NOT FOUND OR v_doctor_id IS NULL THEN
        RAISE EXCEPTION 'Appointment % does not exist, is not scheduled, or has no doctor',
            p_appointment_id;
    END IF;
    IF p_diagnosis IS NULL OR btrim(p_diagnosis) = '' THEN
        RAISE EXCEPTION 'Diagnosis is required';
    END IF;
    IF p_diagnosis_datetime IS NULL
       OR p_diagnosis_datetime < v_start OR p_diagnosis_datetime > v_end THEN
        RAISE EXCEPTION 'Consultation time must be within the appointment slot';
    END IF;

    INSERT INTO public.medical_record (
        patient_id, doctor_id, diagnosis, symptoms, treatment_provided,
        appointment_id, diagnosis_datetime, is_remote, patient_verified_at,
        doctor_signed_at, retention_end_date
    )
    VALUES (
        v_patient_id, v_doctor_id, p_diagnosis,
        COALESCE(p_symptoms, (
            SELECT a.request_symptoms FROM public.appointment a
            WHERE a.appointment_id = p_appointment_id
        )),
        p_treatment_provided, p_appointment_id, p_diagnosis_datetime, p_is_remote,
        p_patient_verified_at, p_doctor_signed_at, NULL
    )
    RETURNING medical_record_id INTO v_record_id;

    UPDATE public.appointment
    SET status = 'completed'
    WHERE appointment_id = p_appointment_id;

    RETURN v_record_id;
END;
$$;

-- 9. Complete an appointment after the consultation.
CREATE OR REPLACE FUNCTION public.complete_appointment(p_appointment_id INTEGER)
RETURNS BOOLEAN
LANGUAGE plpgsql
AS $$
BEGIN
    UPDATE public.appointment
    SET status = 'completed'
    WHERE appointment_id = p_appointment_id
      AND status NOT IN ('cancelled', 'completed')
      AND EXISTS (
          SELECT 1
          FROM public.medical_record m
          WHERE m.patient_id = appointment.patient_id
            AND m.doctor_id = appointment.doctor_id
            AND m.diagnosis_datetime >= appointment.scheduled_start
            AND m.diagnosis_datetime <= appointment.scheduled_end
      );
    RETURN FOUND;
END;
$$;

-- 10. Create the consultation record. Schema trigger fills/validates retention_end_date.
CREATE OR REPLACE FUNCTION public.create_consultation_record(
    p_patient_id INTEGER,
    p_doctor_id INTEGER,
    p_diagnosis TEXT,
    p_symptoms TEXT,
    p_treatment_provided TEXT,
    p_diagnosis_datetime TIMESTAMP,
    p_is_remote BOOLEAN DEFAULT FALSE,
    p_patient_verified_at TIMESTAMP DEFAULT NULL,
    p_doctor_signed_at TIMESTAMP DEFAULT NULL
)
RETURNS INTEGER
LANGUAGE plpgsql
AS $$
DECLARE v_record_id INTEGER;
BEGIN
    INSERT INTO public.medical_record (
        patient_id, doctor_id, diagnosis, symptoms, treatment_provided,
        diagnosis_datetime, is_remote, patient_verified_at,
        doctor_signed_at, retention_end_date
    )
    VALUES (
        p_patient_id, p_doctor_id, p_diagnosis, p_symptoms,
        p_treatment_provided, p_diagnosis_datetime, p_is_remote,
        p_patient_verified_at, p_doctor_signed_at, NULL
    )
    RETURNING medical_record_id INTO v_record_id;
    RETURN v_record_id;
END;
$$;

-- 11. Read records for an authorized manager/doctor role.
CREATE OR REPLACE FUNCTION public.get_patient_medical_records(p_patient_id INTEGER)
RETURNS TABLE (
    medical_record_id INTEGER,
    diagnosis_datetime TIMESTAMP,
    symptoms TEXT,
    diagnosis TEXT,
    treatment_provided TEXT,
    doctor_id INTEGER,
    doctor_name VARCHAR,
    is_diagnosis_secret BOOLEAN,
    retention_end_date DATE
)
LANGUAGE sql STABLE
AS $$
    SELECT m.medical_record_id, m.diagnosis_datetime, m.symptoms,
           m.diagnosis, m.treatment_provided, d.doctor_id, d.full_name,
           m.is_diagnosis_secret, m.retention_end_date
    FROM public.medical_record m
    JOIN public.doctor d ON d.doctor_id = m.doctor_id
    WHERE m.patient_id = p_patient_id
    ORDER BY m.diagnosis_datetime DESC;
$$;

-- Demo calls (IDs are based on demo-flows.md's first ID set; adjust if using checklist IDs):
-- SELECT remove_doctor_availability_slot(1, DATE '2027-01-14', TIME '14:00');
-- SELECT remove_car_area_coverage(2, DATE '2027-01-14', 12);
-- SELECT * FROM get_appointments_for_period('2027-01-14', '2027-01-15');
-- SELECT reassign_appointment(9002, 2, NULL);
-- SELECT reassign_appointment(9002, NULL, 3);
-- SELECT complete_appointment(9002);
