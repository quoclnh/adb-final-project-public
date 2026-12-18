BEGIN;

-- A request exists before a doctor or patrol car has been assigned.
ALTER TABLE public.appointment
    ALTER COLUMN doctor_id DROP NOT NULL,
    ALTER COLUMN status SET DEFAULT 'init';

ALTER TABLE public.appointment
    ADD COLUMN request_symptoms TEXT,
    ADD COLUMN pickup_address TEXT,
    ADD COLUMN pickup_location geometry(Point, 4326),
    ADD COLUMN request_submission_key UUID;

CREATE UNIQUE INDEX appointment_request_submission_key
    ON public.appointment(request_submission_key)
    WHERE request_submission_key IS NOT NULL;

UPDATE public.appointment
SET status = 'scheduled'
WHERE status IS NULL;

-- A route plan groups the externally calculated drive-to-pickup and
-- pickup-to-clinic legs and persists manager approval.
CREATE TABLE public.appointment_route_plan (
    route_plan_id SERIAL PRIMARY KEY,
    appointment_id INTEGER NOT NULL
        REFERENCES public.appointment(appointment_id) ON DELETE CASCADE,
    patrol_car_id INTEGER NOT NULL
        REFERENCES public.patrol_car(patrol_car_id),
    plan_type VARCHAR(12) NOT NULL
        CHECK (plan_type IN ('original', 'replacement')),
    status VARCHAR(12) NOT NULL DEFAULT 'proposed'
        CHECK (status IN ('proposed', 'approved', 'superseded', 'rejected')),
    created_at TIMESTAMP NOT NULL DEFAULT LOCALTIMESTAMP,
    approved_at TIMESTAMP,
    CHECK (status <> 'approved' OR approved_at IS NOT NULL)
);

CREATE UNIQUE INDEX appointment_route_plan_one_approved
    ON public.appointment_route_plan(appointment_id)
    WHERE status = 'approved';

CREATE TABLE public.appointment_route_plan_leg (
    route_plan_id INTEGER NOT NULL
        REFERENCES public.appointment_route_plan(route_plan_id) ON DELETE CASCADE,
    leg_order SMALLINT NOT NULL CHECK (leg_order IN (1, 2)),
    leg_type VARCHAR(20) NOT NULL
        CHECK (leg_type IN ('car_to_pickup', 'pickup_to_clinic')),
    from_location geometry(Point, 4326) NOT NULL,
    to_location geometry(Point, 4326) NOT NULL,
    path geometry(LineString, 4326) NOT NULL,
    distance_m NUMERIC(10, 2) CHECK (distance_m IS NULL OR distance_m >= 0),
    travel_time INTERVAL CHECK (travel_time IS NULL OR travel_time >= INTERVAL '0'),
    PRIMARY KEY (route_plan_id, leg_order),
    UNIQUE (route_plan_id, leg_type),
    CHECK (
        (leg_order = 1 AND leg_type = 'car_to_pickup')
        OR (leg_order = 2 AND leg_type = 'pickup_to_clinic')
    )
);

CREATE TABLE public.appointment_assignment_history (
    assignment_change_id SERIAL PRIMARY KEY,
    appointment_id INTEGER NOT NULL
        REFERENCES public.appointment(appointment_id) ON DELETE CASCADE,
    previous_doctor_id INTEGER REFERENCES public.doctor(doctor_id),
    new_doctor_id INTEGER REFERENCES public.doctor(doctor_id),
    previous_patrol_car_id INTEGER REFERENCES public.patrol_car(patrol_car_id),
    new_patrol_car_id INTEGER REFERENCES public.patrol_car(patrol_car_id),
    changed_at TIMESTAMP NOT NULL DEFAULT LOCALTIMESTAMP,
    CHECK (
        previous_doctor_id IS DISTINCT FROM new_doctor_id
        OR previous_patrol_car_id IS DISTINCT FROM new_patrol_car_id
    )
);

COMMIT;
