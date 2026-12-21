-- =====================================================================
-- ADB Final Project, Healthcare System
-- Final schema for PostgreSQL 15 or newer with PostGIS, extended from the Assignment 1 schema
-- Run it once in an empty database. It turns on the two extensions it needs.
--
-- Mapping rules used (lecture slides 27 to 35):
--   strong entity        becomes a table with its own primary key
--   weak entity          becomes a table whose key is the owner key plus its identifying attribute
--   1:1 relationship     becomes a unique foreign key on one side
--   1:N relationship     becomes a foreign key on the N side
--   M:N relationship     becomes a junction table whose key is both foreign keys
--   high level entity    becomes a table with its own attributes and a foreign key to each participant
--   composite attribute  becomes one column per component
--
-- Changes from Assignment 1 (from the specifications and from how our app works):
--   patient              added identity_number, date_of_birth
--   doctor               added license_number, is_available
--   patrol_car           added is_available
--   medical_record       added symptoms, is_diagnosis_secret, secret_reason,
--                        patient_verified_at, doctor_signed_at, retention_end_date
--   evidence             renamed evidence_file to file_path,
--                        added file_size, file_hash, recorded_at, stored_at, retention_end_date
--   route                added calculated_at, visit_order
--   doctor_availability  the day is a date, so each session on each date is one row
--   operating_schedule   the day is a date, so each day of operation is one row
--   covers               now links operating_schedule (car and date) with area,
--                        added start_hour, end_hour
--   new tables           app_user, consent, access_log, traffic_condition
--   removed table        patient_availability, because the patient picks the time when booking
--   new rules            no double booking of a doctor, a car or a patient,
--                        no overlapping sessions of a doctor,
--                        covered hours within the hours of the day,
--                        consent before recording, legal retention,
--                        access by own patients only, a secret diagnosis is not shown to the patient,
--                        no deletion before the end of retention, log lines that cannot be changed
-- =====================================================================

CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS btree_gist;   -- lets one EXCLUDE constraint mix = and &&

-- A range of times of day, used to stop two sessions or two covered areas from overlapping
CREATE TYPE timerange AS RANGE (subtype = time);

-- =====================================================================
-- 1. Strong entities
-- =====================================================================

CREATE TABLE patient (
    patient_id              SERIAL PRIMARY KEY,
    full_name               VARCHAR(255) NOT NULL,
    identity_number         VARCHAR(20) NOT NULL UNIQUE,   -- number of the ID card or resident certificate, used to verify the patient
    date_of_birth           DATE NOT NULL,                 -- needed for the retention rule of minors
    contact_phone           VARCHAR(30),                   -- contact_details.phone
    contact_email           VARCHAR(255),                  -- contact_details.email
    medical_history         TEXT,
    emergency_contact_name  VARCHAR(255),                  -- emergency_contact.name
    emergency_contact_phone VARCHAR(30),                   -- emergency_contact.phone
    current_address         TEXT,
    current_location        geometry(Point, 4326)
);

CREATE TABLE clinic (
    clinic_id       SERIAL PRIMARY KEY,
    clinic_address  TEXT NOT NULL,
    clinic_location geometry(Point, 4326)
);

CREATE TABLE area (
    area_id           SERIAL PRIMARY KEY,
    geographical_area geometry(Polygon, 4326) NOT NULL
);

CREATE TABLE disease (
    disease_id   SERIAL PRIMARY KEY,
    disease_name VARCHAR(255) NOT NULL UNIQUE
);

CREATE TABLE patrol_car (
    patrol_car_id    SERIAL PRIMARY KEY,
    current_location geometry(Point, 4326),
    is_available     BOOLEAN NOT NULL DEFAULT TRUE         -- false when the car becomes unavailable
);

CREATE TABLE equipment (
    equipment_id   SERIAL PRIMARY KEY,
    equipment_name VARCHAR(255) NOT NULL,
    equipment_type VARCHAR(20) NOT NULL CHECK (equipment_type IN ('medical', 'emergency'))
);

-- Live traffic data, for example road sections from the TDX platform
CREATE TABLE traffic_condition (
    condition_id   SERIAL PRIMARY KEY,
    condition_type VARCHAR(20) NOT NULL
        CHECK (condition_type IN ('heavy traffic', 'accident', 'roadblock')),
    road_section   geometry(LineString, 4326) NOT NULL,
    travel_time    INTERVAL CHECK (travel_time >= INTERVAL '0'),   -- time to drive the road section now, NULL when it is closed
    start_time     TIMESTAMP NOT NULL,
    end_time       TIMESTAMP,                                  -- NULL while the condition is still active
    CHECK (end_time IS NULL OR end_time > start_time)
);

-- Doctor N:1 Clinic (works_at) becomes a foreign key in doctor
CREATE TABLE doctor (
    doctor_id      SERIAL PRIMARY KEY,
    full_name      VARCHAR(255) NOT NULL,
    license_number VARCHAR(30) NOT NULL UNIQUE,           -- used to verify the doctor
    contact_phone  VARCHAR(30),                           -- contact_details.phone
    contact_email  VARCHAR(255),                          -- contact_details.email
    specialty      VARCHAR(255),
    is_available   BOOLEAN NOT NULL DEFAULT TRUE,         -- false when the doctor becomes unavailable
    clinic_id      INTEGER NOT NULL REFERENCES clinic(clinic_id)
);

-- An account to log in to the app. USER is a reserved word in SQL, so the table is app_user.
-- App_User 1:1 Patient (account_of) and App_User 1:1 Doctor (account_of) become unique foreign keys.
-- An account is closed, never deleted, because the access log keeps pointing to it.
CREATE TABLE app_user (
    user_id       SERIAL PRIMARY KEY,
    username      VARCHAR(255) NOT NULL UNIQUE,          -- login name, an email address
    password_hash TEXT NOT NULL,                         -- a slow salted hash, never the password itself
    user_role     VARCHAR(10) NOT NULL CHECK (user_role IN ('patient', 'doctor', 'manager', 'admin')),
    is_active     BOOLEAN NOT NULL DEFAULT TRUE,         -- false when the account is closed
    patient_id    INTEGER UNIQUE REFERENCES patient(patient_id),
    doctor_id     INTEGER UNIQUE REFERENCES doctor(doctor_id),
    -- a patient account belongs to one patient, a doctor account to one doctor, an admin account to neither
    CHECK ((user_role = 'patient') = (patient_id IS NOT NULL)),
    CHECK ((user_role = 'doctor') = (doctor_id IS NOT NULL))
);

-- Patrol_Car 1:N Crew_Member (staffed_by) becomes a foreign key in crew_member
CREATE TABLE crew_member (
    crew_member_id SERIAL PRIMARY KEY,
    full_name      VARCHAR(255) NOT NULL,
    is_available   BOOLEAN NOT NULL DEFAULT TRUE,
    patrol_car_id  INTEGER NOT NULL REFERENCES patrol_car(patrol_car_id)
);

-- Patient 1:N Treatment (receives) becomes a foreign key in treatment
CREATE TABLE treatment (
    treatment_id   SERIAL PRIMARY KEY,
    treatment_name VARCHAR(255) NOT NULL,
    is_ongoing     BOOLEAN NOT NULL DEFAULT TRUE,
    patient_id     INTEGER NOT NULL REFERENCES patient(patient_id)
);

-- Patient 1:N Appointment (schedules)
-- Doctor 1:N Appointment (assigned_to)
-- Patrol_Car 1:N Appointment (allocated_to, a car is optional)
CREATE TABLE appointment (
    appointment_id  SERIAL PRIMARY KEY,
    scheduled_start TIMESTAMP NOT NULL,
    scheduled_end   TIMESTAMP NOT NULL,
    priority        INTEGER NOT NULL DEFAULT 1
        CHECK (priority BETWEEN 1 AND 5),            -- higher value = more urgent, 1 = routine, 5 = critical
    appointment_type VARCHAR(30) NOT NULL DEFAULT 'Online consultation',
    patient_id      INTEGER NOT NULL REFERENCES patient(patient_id),
    doctor_id       INTEGER NOT NULL REFERENCES doctor(doctor_id),
    patrol_car_id   INTEGER REFERENCES patrol_car(patrol_car_id) ON DELETE SET NULL,
    CHECK (scheduled_end > scheduled_start),
    CONSTRAINT appointment_type_check
        CHECK (appointment_type IN ('Clinic pickup', 'Online consultation')),
    -- an available doctor, car or patient is one that is not booked at that time
    EXCLUDE USING gist (doctor_id WITH =, tsrange(scheduled_start, scheduled_end) WITH &&),
    EXCLUDE USING gist (patrol_car_id WITH =, tsrange(scheduled_start, scheduled_end) WITH &&),
    EXCLUDE USING gist (patient_id WITH =, tsrange(scheduled_start, scheduled_end) WITH &&)
);

-- Patient 1:N Medical_Record (documented_in)
-- Doctor 1:N Medical_Record (diagnoses)
CREATE TABLE medical_record (
    medical_record_id   SERIAL PRIMARY KEY,
    symptoms            TEXT,                         -- what the patient reports, the patient can always read it
    diagnosis           TEXT NOT NULL,
    treatment_provided  TEXT,
    diagnosis_datetime  TIMESTAMP NOT NULL,
    is_remote           BOOLEAN NOT NULL DEFAULT FALSE,   -- the record notes that the diagnosis was made remotely
    is_diagnosis_secret BOOLEAN NOT NULL DEFAULT FALSE,   -- ticked by the doctor: Keep this diagnosis a secret
    secret_reason       TEXT,                         -- why the patient may not read the diagnosis yet
    patient_verified_at TIMESTAMP,                    -- when the doctor checked the identity of the patient
    doctor_signed_at    TIMESTAMP,                    -- electronic signature of the doctor, due within 24 hours
    retention_end_date  DATE NOT NULL,                -- the record can be deleted after this date
    patient_id          INTEGER NOT NULL REFERENCES patient(patient_id),
    doctor_id           INTEGER NOT NULL REFERENCES doctor(doctor_id),
    appointment_id      INTEGER UNIQUE REFERENCES appointment(appointment_id) ON DELETE SET NULL,
    -- a remote diagnosis needs an identity check before the diagnosis
    CHECK (NOT is_remote OR patient_verified_at IS NOT NULL),
    CHECK (patient_verified_at IS NULL OR patient_verified_at <= diagnosis_datetime),
    CHECK (doctor_signed_at IS NULL OR doctor_signed_at >= diagnosis_datetime),
    -- a secret diagnosis needs a reason
    CHECK (NOT is_diagnosis_secret OR (secret_reason IS NOT NULL AND btrim(secret_reason) <> ''))
);

-- =====================================================================
-- 2. Weak entities (key = owner key + identifying attribute)
-- =====================================================================

-- One row is one session of a doctor on one date. A new week, a holiday or a change
-- of plan adds or deletes rows for those dates, so past sessions stay as they were.
CREATE TABLE doctor_availability (
    doctor_id         INTEGER NOT NULL REFERENCES doctor(doctor_id) ON DELETE CASCADE,
    available_day     DATE NOT NULL,                     -- the date of the session
    start_hour        TIME NOT NULL,
    end_hour          TIME NOT NULL,
    availability_type VARCHAR(20) NOT NULL
        CHECK (availability_type IN ('consultation', 'emergency')),
    PRIMARY KEY (doctor_id, available_day, start_hour),
    CHECK (end_hour > start_hour),
    -- a doctor cannot have two sessions at the same time
    EXCLUDE USING gist (doctor_id WITH =, available_day WITH =,
                        timerange(start_hour, end_hour) WITH &&)
);

CREATE TABLE emergency_location (
    patient_id  INTEGER NOT NULL REFERENCES patient(patient_id) ON DELETE CASCADE,
    location_no INTEGER NOT NULL,
    location    geometry(Point, 4326) NOT NULL,
    emergency_address TEXT,
    PRIMARY KEY (patient_id, location_no)
);

-- One row is one date on which a car operates
CREATE TABLE operating_schedule (
    patrol_car_id   INTEGER NOT NULL REFERENCES patrol_car(patrol_car_id) ON DELETE CASCADE,
    operation_day   DATE NOT NULL,                       -- the date the car operates
    hours_available NUMERIC(4, 1) NOT NULL
        CHECK (hours_available > 0 AND hours_available <= 24),
    PRIMARY KEY (patrol_car_id, operation_day)
);

-- Evidence: the files are kept in a folder or an object store, the database keeps their details
CREATE TABLE evidence (
    medical_record_id  INTEGER NOT NULL REFERENCES medical_record(medical_record_id) ON DELETE CASCADE,
    evidence_no        INTEGER NOT NULL,
    evidence_type      VARCHAR(20) NOT NULL CHECK (evidence_type IN ('video', 'image')),
    file_path          TEXT NOT NULL UNIQUE,              -- path of the file in the folder or object store
    file_size          BIGINT NOT NULL CHECK (file_size > 0),   -- bytes
    file_hash          CHAR(64) NOT NULL
        CHECK (file_hash ~ '^[0-9a-f]{64}$'),             -- SHA-256 of the file in hex, proof that it is unchanged
    recorded_at        TIMESTAMP NOT NULL,                -- when the video or image was recorded
    stored_at          TIMESTAMP NOT NULL,                -- when the file was stored
    retention_end_date DATE NOT NULL,                     -- the file can be deleted after this date
    PRIMARY KEY (medical_record_id, evidence_no),
    CHECK (stored_at >= recorded_at)
);

-- Consent, owned by Medical_Record: who agreed to the diagnosis and the recording, and when
CREATE TABLE consent (
    medical_record_id INTEGER NOT NULL REFERENCES medical_record(medical_record_id) ON DELETE CASCADE,
    consent_type      VARCHAR(20) NOT NULL CHECK (consent_type IN ('diagnosis', 'recording')),
    agreed_by         VARCHAR(255) NOT NULL,   -- the patient, or a parent or guardian for a minor
    agreed_at         TIMESTAMP NOT NULL,
    PRIMARY KEY (medical_record_id, consent_type)
);

-- Access_Log, owned by Medical_Record: who viewed, changed or copied a record, and when
-- Medical_Record 1:N Access_Log (has) is identifying, so the key starts with medical_record_id
-- Evidence 1:N Access_Log (refers_to) becomes a foreign key: the file that was used, NULL for the record itself
-- App_User 1:N Access_Log (performed_by) becomes a foreign key: the doctor, patient or admin who did it
CREATE TABLE access_log (
    medical_record_id INTEGER NOT NULL REFERENCES medical_record(medical_record_id) ON DELETE CASCADE,
    log_no            INTEGER NOT NULL,                  -- the database fills it in when it is left empty
    evidence_no       INTEGER,
    access_type       VARCHAR(10) NOT NULL CHECK (access_type IN ('viewed', 'changed', 'copied')),
    accessed_at       TIMESTAMP NOT NULL DEFAULT LOCALTIMESTAMP,
    user_id           INTEGER NOT NULL REFERENCES app_user(user_id),
    PRIMARY KEY (medical_record_id, log_no),
    -- the file must belong to the same record. If a file is deleted before its record,
    -- the log line stays, because logs are kept for the whole retention period of the record
    FOREIGN KEY (medical_record_id, evidence_no)
        REFERENCES evidence(medical_record_id, evidence_no) ON DELETE SET NULL (evidence_no)
);

-- =====================================================================
-- 3. High level entities (relationships that have their own attributes)
-- =====================================================================

-- Route between Patrol_Car (M) and Patient (N), with its own identifier.
-- One row is one leg of a trip, it ends at the patient.
CREATE TABLE route (
    route_id      SERIAL PRIMARY KEY,
    patrol_car_id INTEGER NOT NULL REFERENCES patrol_car(patrol_car_id) ON DELETE CASCADE,
    patient_id    INTEGER NOT NULL REFERENCES patient(patient_id) ON DELETE CASCADE,
    path          geometry(LineString, 4326) NOT NULL,
    distance      NUMERIC(10, 2),                    -- metres
    travel_time   INTERVAL,
    calculated_at TIMESTAMP NOT NULL,                -- when the route was calculated
    visit_order   INTEGER CHECK (visit_order > 0),   -- place of this patient in the trip of the car
    -- two stops of the same calculated trip cannot have the same place
    UNIQUE (patrol_car_id, calculated_at, visit_order)
);

-- equipped_with between Patrol_Car (M) and Equipment (N)
CREATE TABLE equipped_with (
    patrol_car_id INTEGER NOT NULL REFERENCES patrol_car(patrol_car_id) ON DELETE CASCADE,
    equipment_id  INTEGER NOT NULL REFERENCES equipment(equipment_id) ON DELETE CASCADE,
    is_available  BOOLEAN NOT NULL DEFAULT TRUE,
    PRIMARY KEY (patrol_car_id, equipment_id)
);

-- covers between Operating_Schedule (M) and Area (N): the areas a car covers on each date it operates
CREATE TABLE covers (
    patrol_car_id INTEGER NOT NULL,
    operation_day DATE NOT NULL,
    area_id       INTEGER NOT NULL REFERENCES area(area_id) ON DELETE CASCADE,
    start_hour    TIME NOT NULL,
    end_hour      TIME NOT NULL,
    PRIMARY KEY (patrol_car_id, operation_day, area_id),
    FOREIGN KEY (patrol_car_id, operation_day)
        REFERENCES operating_schedule(patrol_car_id, operation_day) ON DELETE CASCADE,
    CHECK (end_hour > start_hour),
    -- a car cannot cover two areas at the same time on the same day
    EXCLUDE USING gist (patrol_car_id WITH =, operation_day WITH =,
                        timerange(start_hour, end_hour) WITH &&)
);

-- =====================================================================
-- 4. M:N relationships (junction tables)
-- =====================================================================

CREATE TABLE diagnosed_with (
    patient_id INTEGER NOT NULL REFERENCES patient(patient_id) ON DELETE CASCADE,
    disease_id INTEGER NOT NULL REFERENCES disease(disease_id) ON DELETE CASCADE,
    PRIMARY KEY (patient_id, disease_id)
);

CREATE TABLE practices_in (
    doctor_id INTEGER NOT NULL REFERENCES doctor(doctor_id) ON DELETE CASCADE,
    area_id   INTEGER NOT NULL REFERENCES area(area_id) ON DELETE CASCADE,
    PRIMARY KEY (doctor_id, area_id)
);

-- =====================================================================
-- 5. Consent rule: a file can only be stored if the recording was agreed before it was made
-- (Medical Privacy Protection Guidelines: recording during care needs the other side's consent)
-- =====================================================================

CREATE FUNCTION check_recording_consent() RETURNS trigger AS $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM consent c
                   WHERE c.medical_record_id = NEW.medical_record_id
                     AND c.consent_type = 'recording'
                     AND c.agreed_at <= NEW.recorded_at) THEN
        RAISE EXCEPTION 'no recording consent before % for medical record %',
                        NEW.recorded_at, NEW.medical_record_id;
    END IF;
    RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER evidence_needs_consent
    BEFORE INSERT OR UPDATE OF recorded_at, medical_record_id ON evidence
    FOR EACH ROW EXECUTE FUNCTION check_recording_consent();

-- =====================================================================
-- 6. Schedule rule: the hours a car covers areas in one day fit in its hours available that day
-- =====================================================================

CREATE FUNCTION check_cover_hours() RETURNS trigger AS $$
DECLARE
    covered NUMERIC;
    allowed NUMERIC;
BEGIN
    SELECT COALESCE(SUM(EXTRACT(EPOCH FROM (c.end_hour - c.start_hour)) / 3600), 0)
      INTO covered
      FROM covers c
     WHERE c.patrol_car_id = NEW.patrol_car_id AND c.operation_day = NEW.operation_day;
    SELECT o.hours_available
      INTO allowed
      FROM operating_schedule o
     WHERE o.patrol_car_id = NEW.patrol_car_id AND o.operation_day = NEW.operation_day;
    IF covered > allowed THEN
        RAISE EXCEPTION 'patrol car % covers areas for % hours on %, but it is available for % hours',
                        NEW.patrol_car_id, round(covered, 1), NEW.operation_day, allowed;
    END IF;
    RETURN NULL;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER covers_within_hours
    AFTER INSERT OR UPDATE ON covers
    FOR EACH ROW EXECUTE FUNCTION check_cover_hours();

CREATE TRIGGER hours_still_cover_areas
    AFTER UPDATE OF hours_available ON operating_schedule
    FOR EACH ROW EXECUTE FUNCTION check_cover_hours();

-- =====================================================================
-- 7. Retention rules
-- =====================================================================

-- A record is kept at least 7 years (Medical Care Act, Article 70).
-- For a minor it is kept until 7 years after the age of 18, so until the age of 25.
-- If no date is given, the database fills in this legal minimum. An earlier date is refused.
CREATE FUNCTION set_record_retention() RETURNS trigger AS $$
DECLARE
    legal_end DATE;
BEGIN
    SELECT GREATEST(NEW.diagnosis_datetime::date + INTERVAL '7 years',
                    p.date_of_birth + INTERVAL '25 years')::date
      INTO legal_end
      FROM patient p
     WHERE p.patient_id = NEW.patient_id;
    IF NEW.retention_end_date IS NULL THEN
        NEW.retention_end_date := legal_end;
    ELSIF NEW.retention_end_date < legal_end THEN
        RAISE EXCEPTION 'retention end date % is before the legal minimum %',
                        NEW.retention_end_date, legal_end;
    END IF;
    RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER record_retention
    BEFORE INSERT OR UPDATE OF retention_end_date, diagnosis_datetime, patient_id ON medical_record
    FOR EACH ROW EXECUTE FUNCTION set_record_retention();

-- The Ministry of Health and Welfare is still revising how long recordings must be kept,
-- so each file has its own date. If no date is given, the file is kept as long as its record,
-- which is the strict choice if recordings count as medical records.
CREATE FUNCTION set_evidence_retention() RETURNS trigger AS $$
BEGIN
    IF NEW.retention_end_date IS NULL THEN
        SELECT m.retention_end_date
          INTO NEW.retention_end_date
          FROM medical_record m
         WHERE m.medical_record_id = NEW.medical_record_id;
    END IF;
    RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER evidence_retention
    BEFORE INSERT ON evidence
    FOR EACH ROW EXECUTE FUNCTION set_evidence_retention();

-- A record or a file can be deleted only after its retention end date
CREATE FUNCTION prevent_early_deletion() RETURNS trigger AS $$
BEGIN
    IF CURRENT_DATE <= OLD.retention_end_date THEN
        RAISE EXCEPTION 'this % row must be kept until %, it cannot be deleted before then',
                        TG_TABLE_NAME, OLD.retention_end_date;
    END IF;
    RETURN OLD;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER record_kept_until_retention
    BEFORE DELETE ON medical_record
    FOR EACH ROW EXECUTE FUNCTION prevent_early_deletion();

CREATE TRIGGER evidence_kept_until_retention
    BEFORE DELETE ON evidence
    FOR EACH ROW EXECUTE FUNCTION prevent_early_deletion();

-- =====================================================================
-- 8. Access log rules
-- =====================================================================

-- the user who is logged in, NULL when none is set (the web server sets it after login)
CREATE FUNCTION current_user_id() RETURNS INTEGER AS $$
    SELECT NULLIF(current_setting('app.user_id', true), '')::INTEGER
$$ LANGUAGE sql STABLE;

-- An empty log_no gets the next number of its record. The function runs with the rights of its
-- owner, because a patient cannot read the log. The lock stops two new lines from getting one number.
CREATE FUNCTION set_log_no() RETURNS trigger AS $$
BEGIN
    IF NEW.log_no IS NULL THEN
        PERFORM pg_advisory_xact_lock(NEW.medical_record_id);
        SELECT COALESCE(MAX(a.log_no), 0) + 1
          INTO NEW.log_no
          FROM access_log a
         WHERE a.medical_record_id = NEW.medical_record_id;
    END IF;
    RETURN NEW;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

CREATE TRIGGER next_log_no
    BEFORE INSERT ON access_log
    FOR EACH ROW EXECUTE FUNCTION set_log_no();

-- Each tick or untick of the secret box is a change of the record, so the database logs it
-- under the user who did it. With no user logged in, the change is refused.
CREATE FUNCTION log_secret_change() RETURNS trigger AS $$
BEGIN
    INSERT INTO access_log (medical_record_id, access_type, user_id)
    VALUES (NEW.medical_record_id, 'changed', current_user_id());
    RETURN NULL;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER secret_change_logged
    AFTER UPDATE OF is_diagnosis_secret, secret_reason ON medical_record
    FOR EACH ROW
    WHEN (OLD.is_diagnosis_secret IS DISTINCT FROM NEW.is_diagnosis_secret
          OR OLD.secret_reason IS DISTINCT FROM NEW.secret_reason)
    EXECUTE FUNCTION log_secret_change();

-- Nobody changes or deletes a log line with a statement. Only the database itself may do it
-- through a foreign key: clear the file number when a file is deleted, or remove the lines
-- together with their record after its retention period.
CREATE FUNCTION keep_log_lines() RETURNS trigger AS $$
BEGIN
    IF pg_trigger_depth() > 1 THEN       -- called by a foreign key action, not by a statement
        RETURN COALESCE(NEW, OLD);
    END IF;
    RAISE EXCEPTION 'access log lines cannot be changed or deleted';
END $$ LANGUAGE plpgsql;

CREATE TRIGGER log_lines_are_kept
    BEFORE UPDATE OR DELETE ON access_log
    FOR EACH ROW EXECUTE FUNCTION keep_log_lines();

-- =====================================================================
-- 9. Security: who may see the records and the evidence
-- Medical data is sensitive (Personal Data Protection Act, Article 6), so each user sees
-- only what the user needs. After login the web server switches to the role of the user
-- (doctor_role or patient_role) and tells the database who the user is with
--     SELECT set_config('app.user_id', '<user_id>', true)
-- A doctor sees a record, its consents, its files and its log when the doctor made the
-- diagnosis or has an appointment with the patient.
-- A patient reads only the patient's own records, through two views. While a diagnosis is
-- secret, the patient sees the visit and the symptoms, but not the diagnosis, the treatment
-- or the files, because those would show the diagnosis.
-- Users may add log lines but cannot change or delete them. Nobody else gets rights on
-- these tables, because PostgreSQL gives no rights on a new table by default.
-- Encryption in transit is set on the server (ssl = on in postgresql.conf, hostssl in pg_hba.conf).
-- =====================================================================

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'doctor_role') THEN
        CREATE ROLE doctor_role NOLOGIN;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'patient_role') THEN
        CREATE ROLE patient_role NOLOGIN;
    END IF;
    -- The login of the web server switches to these roles with SET ROLE, so it must be a member.
    -- Here the user who runs this script becomes a member, when allowed. For a separate login run
    --     GRANT doctor_role, patient_role TO <web server login>;
    BEGIN
        GRANT doctor_role, patient_role TO CURRENT_USER;
    EXCEPTION WHEN insufficient_privilege THEN
        RAISE NOTICE 'ask the creator of doctor_role and patient_role to grant them to %', current_user;
    END;
END $$;

-- the doctor and the patient of the user who is logged in. They run with the rights of their
-- owner, because no role may read app_user, which holds the password hashes.
CREATE FUNCTION current_doctor_id() RETURNS INTEGER AS $$
    SELECT u.doctor_id FROM app_user u WHERE u.user_id = current_user_id() AND u.is_active
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp;

CREATE FUNCTION current_patient_id() RETURNS INTEGER AS $$
    SELECT u.patient_id FROM app_user u WHERE u.user_id = current_user_id() AND u.is_active
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp;

GRANT SELECT ON patient, doctor, appointment TO doctor_role;
GRANT SELECT, INSERT ON medical_record, consent, evidence, access_log TO doctor_role;
GRANT UPDATE (is_diagnosis_secret, secret_reason) ON medical_record TO doctor_role;
GRANT USAGE ON SEQUENCE medical_record_medical_record_id_seq TO doctor_role;

ALTER TABLE medical_record ENABLE ROW LEVEL SECURITY;
ALTER TABLE consent        ENABLE ROW LEVEL SECURITY;
ALTER TABLE evidence       ENABLE ROW LEVEL SECURITY;
ALTER TABLE access_log     ENABLE ROW LEVEL SECURITY;

-- a doctor sees a record when the doctor made the diagnosis or has an appointment with the patient
CREATE POLICY record_of_my_patient ON medical_record FOR SELECT TO doctor_role
    USING (doctor_id = current_doctor_id()
           OR EXISTS (SELECT 1 FROM appointment a
                      WHERE a.patient_id = medical_record.patient_id
                        AND a.doctor_id = current_doctor_id()));

-- a doctor writes records only under the doctor's own name
CREATE POLICY record_by_me ON medical_record FOR INSERT TO doctor_role
    WITH CHECK (doctor_id = current_doctor_id());

-- only the doctor who made the diagnosis may keep it secret or show it again
CREATE POLICY secret_by_my_doctor ON medical_record FOR UPDATE TO doctor_role
    USING (doctor_id = current_doctor_id())
    WITH CHECK (doctor_id = current_doctor_id());

-- consents, files and log lines follow their record
-- (the subquery only finds the records that the doctor may see)
CREATE POLICY consent_of_my_record ON consent FOR ALL TO doctor_role
    USING (EXISTS (SELECT 1 FROM medical_record m
                   WHERE m.medical_record_id = consent.medical_record_id));

CREATE POLICY evidence_of_my_record ON evidence FOR ALL TO doctor_role
    USING (EXISTS (SELECT 1 FROM medical_record m
                   WHERE m.medical_record_id = evidence.medical_record_id));

CREATE POLICY log_of_my_record ON access_log FOR SELECT TO doctor_role
    USING (EXISTS (SELECT 1 FROM medical_record m
                   WHERE m.medical_record_id = access_log.medical_record_id));

-- a doctor writes log lines only under the doctor's own account
CREATE POLICY log_by_me ON access_log FOR INSERT TO doctor_role
    WITH CHECK (user_id = current_user_id()
                AND EXISTS (SELECT 1 FROM medical_record m
                            WHERE m.medical_record_id = access_log.medical_record_id));

-- what a patient may read. The views run with the rights of their owner and keep only the
-- rows of the patient who is logged in. security_barrier stops a clever query from seeing other rows.
CREATE VIEW my_medical_record WITH (security_barrier) AS
SELECT m.medical_record_id, m.diagnosis_datetime, m.is_remote,
       d.full_name AS doctor_name, d.specialty,
       m.symptoms,
       CASE WHEN m.is_diagnosis_secret THEN NULL ELSE m.diagnosis END          AS diagnosis,
       CASE WHEN m.is_diagnosis_secret THEN NULL ELSE m.treatment_provided END AS treatment_provided,
       m.is_diagnosis_secret
FROM medical_record m
JOIN doctor d ON d.doctor_id = m.doctor_id
WHERE m.patient_id = current_patient_id();

CREATE VIEW my_evidence WITH (security_barrier) AS
SELECT e.medical_record_id, e.evidence_no, e.evidence_type, e.file_path, e.recorded_at
FROM evidence e
JOIN medical_record m ON m.medical_record_id = e.medical_record_id
WHERE m.patient_id = current_patient_id()
  AND NOT m.is_diagnosis_secret;

GRANT SELECT ON my_medical_record, my_evidence TO patient_role;
GRANT INSERT ON access_log TO patient_role;

-- a patient writes a log line when the patient opens or downloads one of the patient's own records
CREATE POLICY log_by_patient ON access_log FOR INSERT TO patient_role
    WITH CHECK (user_id = current_user_id()
                AND access_type IN ('viewed', 'copied')
                AND medical_record_id IN (SELECT r.medical_record_id FROM my_medical_record r));

-- =====================================================================
-- 10. Indexes
-- Primary keys, unique columns and EXCLUDE constraints already have their own index.
-- These add the foreign keys and filters that the queries use, and the spatial columns.
-- =====================================================================

CREATE INDEX doctor_clinic_idx           ON doctor (clinic_id);
CREATE INDEX treatment_patient_idx       ON treatment (patient_id);
CREATE INDEX diagnosed_with_disease_idx  ON diagnosed_with (disease_id);
CREATE INDEX practices_in_area_idx       ON practices_in (area_id);            -- doctors of an area
CREATE INDEX covers_area_day_idx         ON covers (area_id, operation_day);   -- cars of an area on a date
CREATE INDEX crew_member_car_idx         ON crew_member (patrol_car_id);
CREATE INDEX equipped_with_equipment_idx ON equipped_with (equipment_id);
CREATE INDEX appointment_start_idx       ON appointment (scheduled_start);     -- appointments of a day
CREATE INDEX appointment_patient_idx     ON appointment (patient_id, scheduled_start);
CREATE INDEX appointment_doctor_idx      ON appointment (doctor_id, scheduled_start);
CREATE INDEX appointment_car_idx         ON appointment (patrol_car_id, scheduled_start);
CREATE INDEX medical_record_patient_idx  ON medical_record (patient_id, diagnosis_datetime);
CREATE INDEX medical_record_doctor_idx   ON medical_record (doctor_id);
CREATE INDEX evidence_retention_idx      ON evidence (retention_end_date);     -- files whose retention ends
CREATE INDEX access_log_user_idx         ON access_log (user_id, accessed_at);
CREATE INDEX route_patient_idx           ON route (patient_id);
CREATE INDEX traffic_time_idx            ON traffic_condition (start_time, end_time);

CREATE INDEX patient_location_gist    ON patient USING GIST (current_location);
CREATE INDEX clinic_location_gist     ON clinic USING GIST (clinic_location);
CREATE INDEX emergency_location_gist  ON emergency_location USING GIST (location);
CREATE INDEX area_geom_gist           ON area USING GIST (geographical_area);
CREATE INDEX patrol_car_location_gist ON patrol_car USING GIST (current_location);
CREATE INDEX route_path_gist          ON route USING GIST (path);
CREATE INDEX traffic_road_gist        ON traffic_condition USING GIST (road_section);
