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
