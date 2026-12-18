-- 010-cancel-reason-and-document-check.sql
-- 1. A patient or a manager can cancel an appointment and must give a reason.
--    A patient can cancel only an own appointment that has not started yet.
--    A manager can cancel any appointment that is not completed.
--    The reason is kept and shown in My appointments.
-- 2. For an online consultation, the doctor confirms that the identity documents are valid
--    before the consultation is saved. Who confirmed it and when is kept.

CREATE TABLE IF NOT EXISTS public.appointment_cancellation (
    appointment_id    INTEGER PRIMARY KEY
                      REFERENCES public.appointment(appointment_id) ON DELETE CASCADE,
    cancelled_by_role VARCHAR(10) NOT NULL CHECK (cancelled_by_role IN ('Patient', 'Manager')),
    cancelled_by_id   INTEGER,
    reason            VARCHAR(1000) NOT NULL CHECK (length(btrim(reason)) >= 3),
    cancelled_at      TIMESTAMP NOT NULL
);

ALTER TABLE public.appointment_request_identity
    ADD COLUMN IF NOT EXISTS documents_verified_by INTEGER REFERENCES public.doctor(doctor_id),
    ADD COLUMN IF NOT EXISTS documents_verified_at TIMESTAMP;

CREATE OR REPLACE FUNCTION public.cancel_appointment_with_reason(
    p_appointment_id INTEGER,
    p_role           VARCHAR,
    p_actor          INTEGER,
    p_reason         TEXT
)
RETURNS VOID
LANGUAGE plpgsql
AS $$
DECLARE
    v_appointment public.appointment%ROWTYPE;
    v_now TIMESTAMP := now() AT TIME ZONE 'Asia/Taipei';
BEGIN
    IF p_role NOT IN ('Patient', 'Manager') THEN
        RAISE EXCEPTION 'Only a patient or a manager can cancel an appointment';
    END IF;
    IF p_reason IS NULL OR length(btrim(p_reason)) < 3 THEN
        RAISE EXCEPTION 'A cancellation reason of at least 3 characters is required';
    END IF;

    SELECT * INTO v_appointment
    FROM public.appointment
    WHERE appointment_id = p_appointment_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Appointment % does not exist', p_appointment_id;
    END IF;
    IF v_appointment.status IN ('cancelled', 'completed') THEN
        RAISE EXCEPTION 'Appointment % is already %', p_appointment_id, v_appointment.status;
    END IF;
    IF p_role = 'Patient' THEN
        IF v_appointment.patient_id IS DISTINCT FROM p_actor THEN
            RAISE EXCEPTION 'Patients can only cancel their own appointments';
        END IF;
        IF v_appointment.scheduled_start <= v_now THEN
            RAISE EXCEPTION 'The appointment has already started. Ask a manager to cancel it';
        END IF;
    END IF;

    UPDATE public.appointment
    SET status = 'cancelled'
    WHERE appointment_id = p_appointment_id;

    INSERT INTO public.appointment_cancellation (
        appointment_id, cancelled_by_role, cancelled_by_id, reason, cancelled_at
    )
    VALUES (p_appointment_id, p_role, p_actor, btrim(p_reason), v_now);
END;
$$;
