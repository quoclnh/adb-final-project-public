BEGIN;
SET LOCAL search_path=public,pg_catalog;
CREATE TABLE IF NOT EXISTS cw_retention_log(
 id bigint generated always as identity primary key,
 occurred timestamptz not null default clock_timestamp(),
 actor text not null, rid int not null, eno int not null,
 action text not null check(action in ('extend','delete requested','external removal confirmed','storage cleared')),
 old_end date not null, new_end date, reason text not null, digest text not null,
 request_id bigint unique references cw_retention_log(id)
);
CREATE TABLE IF NOT EXISTS cw_retention_pending(
 ticket bigint primary key references cw_retention_log(id), path text unique not null
);
REVOKE ALL ON cw_retention_pending,cw_retention_log FROM PUBLIC;

CREATE OR REPLACE FUNCTION cw_retention_guard() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
 IF TG_TABLE_NAME='cw_retention_log' THEN RAISE EXCEPTION 'Read-only decision history'; END IF;
 IF TG_OP='UPDATE' AND NEW.retention_end_date<OLD.retention_end_date THEN RAISE EXCEPTION 'Cannot shorten evidence retention'; END IF;
 IF EXISTS(SELECT FROM cw_retention_pending WHERE path=NEW.file_path) THEN RAISE EXCEPTION 'Storage cleanup pending'; END IF;
 RETURN NEW;
END $body$;
DROP TRIGGER IF EXISTS cw_decisions_locked ON cw_retention_log;
CREATE TRIGGER cw_decisions_locked BEFORE UPDATE OR DELETE ON cw_retention_log FOR EACH ROW EXECUTE FUNCTION cw_retention_guard();
DROP TRIGGER IF EXISTS cw_file_guard ON evidence;
CREATE TRIGGER cw_file_guard BEFORE INSERT OR UPDATE ON evidence FOR EACH ROW EXECUTE FUNCTION cw_retention_guard();

CREATE OR REPLACE VIEW cw_retention_inventory AS
SELECT e.medical_record_id rid,e.evidence_no eno,e.evidence_type kind,e.file_size bytes,
 e.recorded_at recorded,e.stored_at stored,e.file_hash digest,e.file_path path,
 p.full_name patient,p.patient_id,d.full_name doctor,
 greatest(e.retention_end_date,m.retention_end_date,(m.diagnosis_datetime+interval '7 years')::date,
 (e.recorded_at+interval '7 years')::date,(p.date_of_birth+interval '25 years')::date) until_day,
 e.file_path ~ '^/api/evidence/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}[.](jpg|png|webp|gif|mov|mp4|webm)$' managed,
 md5(to_jsonb(e)::text) version
FROM evidence e JOIN medical_record m USING(medical_record_id)
 JOIN patient p ON p.patient_id=m.patient_id JOIN doctor d ON d.doctor_id=m.doctor_id;
REVOKE ALL ON cw_retention_inventory FROM PUBLIC;

CREATE OR REPLACE FUNCTION cw_retention_list(p_mode text,p_search text,p_page int)
RETURNS jsonb LANGUAGE sql STABLE SET timezone='Asia/Taipei' AS $body$
WITH items AS (
 SELECT *,until_day<current_date due FROM cw_retention_inventory
 WHERE ($1='all' OR ($1='due' AND until_day<current_date) OR ($1='soon' AND until_day BETWEEN current_date AND current_date+30))
 AND strpos(lower(concat_ws(' ',patient,doctor,rid,kind,patient_id)),lower($2))>0
)
SELECT jsonb_build_object('today',current_date,'total',(SELECT count(*) FROM items),
 'rows',coalesce((SELECT jsonb_agg(to_jsonb(q) ORDER BY recorded,rid,eno) FROM
 (SELECT * FROM items ORDER BY recorded,rid,eno LIMIT 15 OFFSET greatest(0,$3-1)*15) q),'[]'),
 'pending',coalesce((SELECT jsonb_agg(jsonb_build_object('ticket',ticket::text,'rid',rid,'eno',eno) ORDER BY ticket)
 FROM cw_retention_pending JOIN cw_retention_log ON id=ticket),'[]'))
$body$;

CREATE OR REPLACE FUNCTION cw_retention_history(p_page int) RETURNS jsonb LANGUAGE sql STABLE SET timezone='Asia/Taipei' AS $body$
 SELECT jsonb_build_object('total',(SELECT count(*) FROM cw_retention_log),'rows',
 coalesce((SELECT jsonb_agg(to_jsonb(q) ORDER BY id) FROM
 (SELECT * FROM cw_retention_log ORDER BY id LIMIT 15 OFFSET greatest(0,$1-1)*15) q),'[]'))
$body$;

CREATE OR REPLACE FUNCTION cw_retention_decide(p_rid int,p_eno int,p_version text,p_until date,p_action text,p_date date,p_reason text,p_actor text,p_confirm text)
RETURNS bigint LANGUAGE plpgsql SET timezone='Asia/Taipei' AS $body$
DECLARE f cw_retention_inventory%rowtype; t bigint;
BEGIN
 IF coalesce(length(trim(p_reason)),0) NOT BETWEEN 3 AND 500 OR nullif(trim(p_actor),'') IS NULL THEN RAISE EXCEPTION 'Reason and actor required'; END IF;
 PERFORM 1 FROM evidence e JOIN medical_record m USING(medical_record_id) JOIN patient p ON p.patient_id=m.patient_id
 WHERE e.medical_record_id=$1 AND e.evidence_no=$2 FOR UPDATE OF e,m,p;
 SELECT * INTO f FROM cw_retention_inventory WHERE rid=$1 AND eno=$2;
 IF NOT FOUND OR f.version IS DISTINCT FROM p_version OR f.until_day IS DISTINCT FROM p_until OR current_date<=f.until_day THEN
 RAISE EXCEPTION 'Protected or changed'; END IF;
 IF p_action='extend' THEN
 IF p_date IS NULL OR NOT isfinite(p_date) OR p_date<=current_date THEN RAISE EXCEPTION 'Choose a future date'; END IF;
 UPDATE evidence SET retention_end_date=p_date WHERE medical_record_id=$1 AND evidence_no=$2;
 ELSIF p_action IN ('delete','external') THEN
 IF p_confirm IS DISTINCT FROM ('DELETE '||$1||'/'||$2) OR (p_action='delete')<>f.managed THEN RAISE EXCEPTION 'Confirmation mismatch'; END IF;
 DELETE FROM evidence WHERE medical_record_id=$1 AND evidence_no=$2;
 IF NOT FOUND THEN RAISE EXCEPTION 'Deletion blocked'; END IF;
 ELSE RAISE EXCEPTION 'Invalid decision'; END IF;
 INSERT INTO cw_retention_log(actor,rid,eno,action,old_end,new_end,reason,digest)
 VALUES(p_actor,$1,$2,CASE p_action WHEN 'extend' THEN 'extend' WHEN 'external' THEN 'external removal confirmed' ELSE 'delete requested' END,
 f.until_day,CASE WHEN p_action='extend' THEN p_date END,trim(p_reason),f.digest) RETURNING id INTO t;
 IF p_action='delete' THEN INSERT INTO cw_retention_pending VALUES(t,f.path); RETURN t; END IF;
 RETURN NULL;
END $body$;

CREATE OR REPLACE FUNCTION cw_retention_target(p_ticket bigint) RETURNS text LANGUAGE sql VOLATILE AS $body$
 SELECT path FROM cw_retention_pending WHERE ticket=$1 FOR UPDATE
$body$;
CREATE OR REPLACE FUNCTION cw_retention_finish(p_ticket bigint,p_actor text) RETURNS void LANGUAGE plpgsql AS $body$
BEGIN
 DELETE FROM cw_retention_pending WHERE ticket=$1;
 IF NOT FOUND THEN RAISE EXCEPTION 'No pending ticket'; END IF;
 INSERT INTO cw_retention_log(actor,rid,eno,action,old_end,reason,digest,request_id)
 SELECT $2,rid,eno,'storage cleared',old_end,reason,digest,id FROM cw_retention_log WHERE id=$1;
END $body$;
REVOKE EXECUTE ON FUNCTION cw_retention_list(text,text,int),cw_retention_history(int),cw_retention_decide(int,int,text,date,text,date,text,text,text),cw_retention_target(bigint),cw_retention_finish(bigint,text) FROM PUBLIC;
COMMIT;
