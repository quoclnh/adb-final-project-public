import { digest } from "./session";
export async function clinical(q: any, one: any, u: any, x: any, check: any) {
  const { user_id: uid, patient_id: p, doctor_id: d, role } = u;
  const { action: a, appointment_id: visit, evidence_no: no } = x;
  let id = x.medical_record_id;
  const manager = role === "manager";
  check(p || d || manager);
  const log = async (type: string, file: any = null) =>
    q(
      "insert into access_log(medical_record_id,user_id,access_type,evidence_no) values($1,$2,$3,$4)",
      [id, uid, type, file],
    );
  if (a === "audit") {
    check(manager || d);
    return {
      history: await q(
        `select l.*,u.username,u.user_role from access_log l join app_user u using(user_id) join medical_record m using(medical_record_id) where ($1::int is null or m.doctor_id=$1) and ($2::int is null or m.medical_record_id=$2) order by accessed_at desc`,
        [d, id || null],
      ),
    };
  }
  if (a === "createRecord") {
    check(d && x.verified === "yes", "Verify the patient’s identity first.");
    const appointment = await one(
      "select * from appointment where appointment_id=$1 and doctor_id=$2 and lower(coalesce(status,'')) not in ('cancelled','completed') for update",
      [visit, d],
    );
    check(appointment);
    check(
      await one(
        "select from agreement where appointment_id=$1 and kind='diagnosis'",
        [visit],
      ),
      "The patient must consent to diagnosis before this consultation.",
    );
    const record = await one(
      `insert into medical_record(appointment_id,patient_id,doctor_id,symptoms,diagnosis,treatment_provided,diagnosis_datetime,is_remote,is_diagnosis_secret,secret_reason,patient_verified_at,doctor_signed_at)
 values($1,$2,$3,$4,$5,$6,localtimestamp,$7,$8,$9,localtimestamp,localtimestamp) returning medical_record_id`,
      [
        visit,
        appointment.patient_id,
        d,
        x.symptoms,
        x.diagnosis,
        x.provided,
        !appointment.patrol_car_id,
        x.secret === "yes",
        x.secret === "yes" ? x.reason : null,
      ],
    );
    id = record.medical_record_id;
    await q(
      "insert into consent select $1,kind,signer,agreed from agreement where appointment_id=$2",
      [id, visit],
    );
    await q(
      "update appointment set status='Completed' where appointment_id=$1",
      [visit],
    );
    await log("changed");
    return { saved: [record] };
  }
  if (a === "records") {
    const records = await q(
      `select m.medical_record_id,m.appointment_id,m.patient_id,m.doctor_id,dc.full_name doctor,m.symptoms,m.diagnosis,m.treatment_provided,m.diagnosis_datetime,m.is_remote,m.patient_verified_at,m.doctor_signed_at,m.retention_end_date${d ? ",m.is_diagnosis_secret,m.secret_reason" : ""}
 from medical_record m join doctor dc using(doctor_id)
 where m.patient_id=$1 and (($2::int is null and not m.is_diagnosis_secret) or m.doctor_id=$2)
 and (not $3::boolean or m.is_remote) order by m.diagnosis_datetime desc`,
      [p || x.patient_id, d, x.remote === "yes"],
    );
    const ids = records.map((r: any) => r.medical_record_id);
    await q(
      "insert into access_log(medical_record_id,user_id,access_type) select unnest($1::int[]),$2,'viewed'",
      [ids, uid],
    );
    const files = await q(
      `select e.medical_record_id,e.evidence_no,e.evidence_type,e.file_size,e.file_hash,e.recorded_at,e.stored_at,e.retention_end_date,(b.bytes is not null) file_available from evidence e left join attachment b using(medical_record_id,evidence_no) where e.medical_record_id=any($1::int[])`,
      [ids],
    );
    await q(
      "insert into access_log(medical_record_id,evidence_no,user_id,access_type) select medical_record_id,evidence_no,$2,'viewed' from evidence where medical_record_id=any($1::int[])",
      [ids, uid],
    );
    return {
      records,
      consent: await q(
        "select * from consent where medical_record_id=any($1::int[])",
        [ids],
      ),
      evidence: files,
    };
  }
  const r = await one(
    "select * from medical_record where medical_record_id=$1 for update",
    [id],
  );
  check(
    r &&
      (d
        ? d === r.doctor_id
        : !r.is_diagnosis_secret && (manager || p === r.patient_id)),
  );
  if (a === "agreeRecord") {
    check(p && x.agree === "yes");
    await q(
      "insert into consent select $1,'recording',full_name,localtimestamp from patient where patient_id=$2",
      [id, p],
    );
  } else if (a === "release") {
    check(d && r.is_diagnosis_secret);
    await q(
      "update medical_record set is_diagnosis_secret=false,secret_reason=null where medical_record_id=$1",
      [id],
    );
    return {};
  } else if (a === "editRecord") {
    check(d);
    await q(
      "update medical_record set symptoms=$2,diagnosis=$3,treatment_provided=$4,doctor_signed_at=localtimestamp where medical_record_id=$1",
      [id, x.symptoms, x.diagnosis, x.provided],
    );
  } else if (a === "upload") {
    check(d);
    const bytes = Buffer.from(x.file || "", "base64");
    const mime =
      bytes.subarray(0, 8).toString("hex") === "89504e470d0a1a0a"
        ? "image/png"
        : bytes.subarray(0, 3).toString("hex") === "ffd8ff"
          ? "image/jpeg"
          : bytes.subarray(4, 8).toString() === "ftyp"
            ? "video/mp4"
            : "";
    check(
      mime && bytes.length <= 5242880,
      "Use a PNG, JPEG or MP4 up to 5 MB.",
    );
    check(
      x.recorded &&
        (await one(
          "select from consent where medical_record_id=$1 and consent_type='recording' and agreed_at<=$2::timestamp and $2::timestamp<=localtimestamp",
          [id, x.recorded],
        )),
      "Enter the actual Taiwan recording time after consent and no later than now.",
    );
    const n = (
      await one(
        "select coalesce(max(evidence_no),0)+1 n from evidence where medical_record_id=$1",
        [id],
      )
    ).n;
    await q(
      "insert into evidence(medical_record_id,evidence_no,evidence_type,file_path,file_size,file_hash,recorded_at,stored_at) values($1,$2,$3,$4,$5,$6,$7,localtimestamp)",
      [
        id,
        n,
        mime.startsWith("image") ? "image" : "video",
        "db://" + id + "/" + n,
        bytes.length,
        digest(bytes),
        x.recorded,
      ],
    );
    await q("insert into attachment values($1,$2,$3,$4)", [id, n, bytes, mime]);
    await log("changed", n);
    return {
      uploaded: [
        { medical_record_id: id, evidence_no: n, hash: digest(bytes) },
      ],
    };
  } else {
    check(a === "download" || (a === "verify" && (manager || d)));
    const file = await one(
      "select file_hash,bytes,mime from evidence left join attachment using(medical_record_id,evidence_no) where medical_record_id=$1 and evidence_no=$2",
      [id, no],
    );
    check(file, "Evidence not found.");
    const candidate = a === "verify" && x.file;
    const calculated = candidate
      ? digest(Buffer.from(x.file, "base64"))
      : file.bytes
        ? digest(file.bytes)
        : null;
    const ok = calculated === file.file_hash;
    await log(a === "download" && ok ? "copied" : "viewed", no);
    if (a === "download" && ok)
      return { download: file.bytes.toString("base64"), mime: file.mime };
    return {
      integrity: [
        {
          source: candidate ? "Selected copy" : "Stored file",
          result: !calculated
            ? "Original file unavailable"
            : ok
              ? "Verified"
              : candidate
                ? "Mismatch — copy differs"
                : "Mismatch — download blocked",
          ...(p ? {} : { stored: file.file_hash, calculated }),
        },
      ],
    };
  }
  await log("changed");
  return {};
}
