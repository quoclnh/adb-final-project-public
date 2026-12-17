SET search_path = public, ag_catalog;
-- Applied once in a fresh teaching database
DO $$ DECLARE r record; BEGIN
FOR r IN SELECT table_name t,column_name c FROM information_schema.columns WHERE table_schema='public' AND column_default LIKE 'nextval%' LOOP
 EXECUTE format('SELECT setval(pg_get_serial_sequence(%L,%L),coalesce(max(%I),1),count(*)>0) FROM %I',r.t,r.c,r.c,r.t);
END LOOP; END $$;
ALTER TABLE app_user ADD manager boolean default false, ADD local_hash text;
INSERT INTO app_user(username,password_hash,user_role,patient_id)
SELECT 'cw.patient.'||patient_id,'disabled','patient',patient_id FROM patient WHERE NOT EXISTS (select from app_user u where u.patient_id=patient.patient_id);
INSERT INTO app_user(username,password_hash,user_role,doctor_id)
SELECT 'cw.doctor.'||doctor_id,'disabled','doctor',doctor_id FROM doctor WHERE NOT EXISTS (select from app_user u where u.doctor_id=doctor.doctor_id);
INSERT INTO app_user(username,password_hash,user_role,manager) VALUES ('care.manager','disabled','admin',true),('care.dispatch','disabled','admin',false);
CREATE TABLE portal_session(token text primary key, uid int references app_user,expires timestamptz);
CREATE TABLE agreement(appointment_id int references appointment,kind text check(kind in('diagnosis','recording')),signer text,agreed timestamp default localtimestamp, primary key(appointment_id,kind));
ALTER TABLE medical_record ADD appointment_id int unique references appointment;
CREATE TABLE attachment(medical_record_id int,evidence_no int,bytes bytea not null, mime text,primary key(medical_record_id,evidence_no),foreign key(medical_record_id,evidence_no) references evidence);
CREATE TABLE trip_plan(id serial primary key,car int,created timestamp default localtimestamp,day date,clinic int,area int,legs jsonb,created_by int references app_user);
DO $$ DECLARE r record; BEGIN
FOR r IN SELECT conname FROM pg_constraint WHERE conrelid='appointment'::regclass AND contype='x' LOOP EXECUTE format('ALTER TABLE appointment DROP CONSTRAINT %I',r.conname); END LOOP; END $$;
ALTER TABLE appointment
 ADD EXCLUDE USING gist(doctor_id WITH =, tsrange(scheduled_start,scheduled_end) WITH &&) WHERE(lower(coalesce(status,''))<>'cancelled'),
 ADD EXCLUDE USING gist(patient_id WITH =, tsrange(scheduled_start,scheduled_end) WITH &&) WHERE(lower(coalesce(status,''))<>'cancelled'),
 ADD EXCLUDE USING gist(patrol_car_id WITH =, tsrange(scheduled_start,scheduled_end) WITH &&) WHERE(lower(coalesce(status,''))<>'cancelled');
