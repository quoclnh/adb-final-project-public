-- Each run groups a day's assigned pickup appointments by area and destination.
SELECT a.appointment_id, a.patient_id, p.full_name, a.scheduled_start, a.priority,
       a.patrol_car_id, d.clinic_id, ar.area_id,
       ST_X(p.current_location) AS lon, ST_Y(p.current_location) AS lat,
       ST_X(c.clinic_location) AS clinic_lon, ST_Y(c.clinic_location) AS clinic_lat
FROM appointment a JOIN patient p USING(patient_id)
JOIN doctor d USING(doctor_id) JOIN clinic c USING(clinic_id)
JOIN area ar ON ST_Covers(ar.geographical_area,p.current_location)
WHERE a.patrol_car_id IS NOT NULL AND a.scheduled_start::date=$1::date
AND ($2::int IS NULL OR ar.area_id=$2) AND ($3::int IS NULL OR d.clinic_id=$3)
AND lower(coalesce(a.status,'scheduled'))<>'cancelled'
ORDER BY a.scheduled_start,a.appointment_id;
