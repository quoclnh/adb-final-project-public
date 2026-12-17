-- Reviewed functions from basic.sql. Corrected the doctor date comparison.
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
          AND a.scheduled_start <= p_end
          AND a.scheduled_end >= p_start
		  and (a.status = p_status or coalesce(p_status,'') = '')
        ORDER BY a.scheduled_start;

    RETURN v_out;
END;
$$ LANGUAGE plpgsql;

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
