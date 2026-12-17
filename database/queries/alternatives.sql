-- Free 30-minute consultation slots. A null candidate array selects SQL-only discovery.
WITH candidates AS (
 SELECT DISTINCT d.doctor_id, d.full_name, d.specialty, d.clinic_id
 FROM doctor source
 JOIN practices_in home ON home.doctor_id=source.doctor_id
 JOIN practices_in nearby ON nearby.area_id=home.area_id
 JOIN doctor d ON d.doctor_id=nearby.doctor_id
 WHERE source.doctor_id=$1 AND d.doctor_id<>$1 AND d.is_available
 AND d.specialty=source.specialty AND ($4::int[] IS NULL OR d.doctor_id=ANY($4))
), slots AS (
 SELECT c.*, t AS start_at, t+interval '30 minutes' AS end_at
 FROM candidates c JOIN doctor_availability av USING(doctor_id)
 CROSS JOIN LATERAL generate_series(av.available_day+av.start_hour,
   av.available_day+av.end_hour-interval '30 minutes', interval '30 minutes') t
 WHERE av.available_day=$3::date AND av.availability_type='consultation'
)
SELECT s.* FROM slots s
WHERE NOT EXISTS (SELECT 1 FROM appointment a
 WHERE lower(coalesce(a.status,''))<>'cancelled' AND (a.doctor_id=s.doctor_id OR a.patient_id=$2)
 AND a.scheduled_start<s.end_at AND a.scheduled_end>s.start_at)
ORDER BY start_at, doctor_id LIMIT 80;
