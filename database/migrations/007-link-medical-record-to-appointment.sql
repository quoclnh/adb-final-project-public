BEGIN;

ALTER TABLE public.medical_record
    ADD COLUMN IF NOT EXISTS appointment_id INTEGER
        UNIQUE REFERENCES public.appointment(appointment_id) ON DELETE SET NULL;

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

COMMIT;
