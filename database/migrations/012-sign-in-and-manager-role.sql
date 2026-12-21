-- Sign in and sign up for the web application.
-- 1. app_user gets a manager role, because the web has a Manager workspace.
-- 2. The id sequences catch up with the seeded rows, so sign up can insert new patients and accounts.
-- 3. Four synthetic demo accounts get a known password. Only the salted hash is stored here.
--    Demo accounts: manager@careway.example, admin@careway.example,
--    meiwen.lee.md11@example.com (doctor 11), linkai.lai365@example.com (patient 198).
-- Safe to run more than once.

BEGIN;

ALTER TABLE public.app_user DROP CONSTRAINT IF EXISTS app_user_user_role_check;
ALTER TABLE public.app_user
  ADD CONSTRAINT app_user_user_role_check
  CHECK (user_role IN ('patient', 'doctor', 'manager', 'admin'));

-- usernames are emails, compared without case
CREATE UNIQUE INDEX IF NOT EXISTS app_user_username_lower_key ON public.app_user (lower(username));

SELECT setval(pg_get_serial_sequence('public.app_user', 'user_id'),
              GREATEST((SELECT COALESCE(max(user_id), 0) FROM public.app_user), 1));
SELECT setval(pg_get_serial_sequence('public.patient', 'patient_id'),
              GREATEST((SELECT COALESCE(max(patient_id), 0) FROM public.patient), 1));

INSERT INTO public.app_user (username, password_hash, user_role)
VALUES ('manager@careway.example', 'pbkdf2_sha256$100000$AsDdsFn8jOXSMG6$m0eK67roEo5uQ5pOHG2iN8GJ9yyBx/3fddfjrWhKqeQ=', 'manager'),
       ('admin@careway.example',   'pbkdf2_sha256$100000$3ChtD4S9l5Fu25N9$pD+qAoVh8HZPesL8tMuj9AkVRQ+taNjkPDLTdBS2yzI=', 'admin')
ON CONFLICT (username) DO UPDATE SET password_hash = EXCLUDED.password_hash, is_active = TRUE;

UPDATE public.app_user
   SET password_hash = 'pbkdf2_sha256$100000$t1Yt8dotbr6FTpA$u9rpZdIloul2V6JPnBaXaysOI2V/8IouSlVbFIYxdvE='
 WHERE username = 'meiwen.lee.md11@example.com' AND doctor_id = 11;

UPDATE public.app_user
   SET password_hash = 'pbkdf2_sha256$100000$xot8kz3ymq3D8rF$ttV9RNFfMCSCaIjusSnBXtbOtN7oRwsKsd6Fo01LN1M='
 WHERE username = 'linkai.lai365@example.com' AND patient_id = 198;

COMMIT;
