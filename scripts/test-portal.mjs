import { classroomCode } from "./demo-code.mjs";
import fs from "node:fs";
import assert from "node:assert/strict";
if (!process.env.CAREWAY_DIR?.startsWith(".careway-test"))
  throw Error("Use a disposable .careway-test directory");
const origin = "http://127.0.0.1:3000";
let cookie = "";
const pass = fs.readFileSync(".careway-key", "utf8").trim();
async function call(action, data = {}, fail = false) {
  const res = await fetch(origin + "/api/care", {
    method: "POST",
    headers: { "Content-Type": "application/json", origin, cookie },
    body: JSON.stringify({ action, ...data }),
  });
  if (res.headers.get("set-cookie"))
    cookie = res.headers.get("set-cookie").split(";")[0];
  const b = await res.json();
  console.log(action, res.status, b.error || Object.keys(b));
  assert.equal(res.ok, !fail);
  return b;
}
const login = (username) =>
  call("login", { username, password: classroomCode(pass, username) });
const sample = {
  day: "2026-12-01",
  appointment_id: 516,
  patient_id: 1,
  doctor_id: 48,
  car: 26,
  area_id: 15,
  clinic_id: 11,
  seats: 10,
  speed: 35,
  departure: "00:00",
};
await login("care.manager");
await call("accounts");
await call("directory");
await call("fleet", sample);
await call("traffic");
const defaults = JSON.parse(fs.readFileSync("lib/defaults.json"));
for (const name of Object.keys(JSON.parse(fs.readFileSync("lib/spatial.json"))))
  await call("spatial", { ...defaults, name });
await call("groups", sample);
await call("hours", { ...sample, day: "2028-01-01", hours: 10, weeks: 4 });
await call("coverage", {
  ...sample,
  day: "2028-01-01",
  start: "13:00",
  end: "16:00",
  weeks: 4,
});
await call("incident", {
  condition_type: "heavy traffic",
  road_section: "LINESTRING(120 24,121 25)",
  minutes: 3,
  from_time: "2028-01-01T08:00",
});

assert.equal((await call("plan", sample)).legs.length, 6);
await call("savePlan", sample);
await call("plans", sample);
const region = (
  await call("spatial", { name: "area_containing_patient", patient_id: 1 })
).area_containing_patient[0];
await call("coverage", {
  ...sample,
  area_id: region.area_id,
  day: "2028-01-01",
  start: "08:00",
  end: "12:00",
  weeks: 1,
});
await login("care.dispatch");
await call("records", sample, true);
await login("patient1");
await call("profile");
await call("accounts", {}, true);
await call("location", { location_no: 99, lon: 121, lat: 24 });
await call("removeLocation", { location_no: 99 });
await call("appointments");
const alt = await call("alternatives", sample);
assert(alt.slots.length);
const slot = alt.slots[0];
const booking = {
  ...sample,
  mode: "Online",
  chosen: slot.doctor_id,
  when: slot.start_at,
  doctor_id: "",
};
await call("slots", booking);
const id = (await call("book", booking)).booking[0].appointment_id;
await call("book", booking, true);
const other = (await call("retime", { ...sample, appointment_id: id }))
  .slots[0];
assert(other);
const moved = await call("move", {
  ...sample,
  appointment_id: id,
  mode: "Online",
  chosen: other.doctor_id,
  when: other.start_at,
});
await call("cancel", { appointment_id: moved.booking[0].appointment_id });
await login("doctor48");
await call("practice", { ...sample, until: "2026-12-31" });
await call("schedule", {
  day: "2028-01-01",
  until: "2028-02-01",
  start: "08:00",
  end: "12:00",
  weeks: 4,
  kind: "consultation",
});
await call("treatment", { ...sample, treatment: "Example care" });

await call("profile", sample);
const notes = {
  ...sample,
  verified: "yes",
  secret: "yes",
  reason: "Discuss in person",
  diagnosis: "Classroom example",
  provided: "Review",
  symptoms: "Example",
};
await call("createRecord", notes, true);
await login("patient1");
for (const kind of ["diagnosis", "recording"])
  await call("consent", { ...sample, agree: "yes", kind });
await login("doctor48");
const rec = {
  medical_record_id: (await call("createRecord", notes)).saved[0]
    .medical_record_id,
  evidence_no: 1,
};
await call("editRecord", { ...notes, ...rec });
await new Promise((r) => setTimeout(r, 1300));
const file = fs
  .readFileSync("public/evidence/maya-diary.png")
  .toString("base64");
await call("upload", {
  ...rec,
  file,
  recorded: new Date(Date.now() + 28800000).toISOString().slice(0, 19),
});
assert.equal((await call("verify", rec)).integrity[0].result, "Verified");
assert(
  (
    await call("verify", {
      ...rec,
      file: Buffer.from("altered copy").toString("base64"),
    })
  ).integrity[0].result.includes("Mismatch"),
);
await login("patient1");
assert(
  !(await call("records")).records.some(
    (r) => r.medical_record_id === rec.medical_record_id,
  ),
);
await call("download", rec, true);
await login("doctor48");
await call("release", rec);
await login("patient1");
assert(
  (await call("records")).records.some(
    (r) => r.medical_record_id === rec.medical_record_id,
  ),
);
assert.equal((await call("download", rec)).download, file);
const newSlot = (await call("slots", { ...sample, day: "2028-01-01" }))
  .slots[0];
const newBooking = await call("book", {
  ...sample,
  day: "2028-01-01",
  mode: "Pickup",
  chosen: 48,
  when: newSlot.start_at,
});
const swap = {
  ...sample,
  appointment_id: newBooking.booking[0].appointment_id,
};
const choice = (await call("alternatives", swap)).slots[0];
assert(choice);
await call("replace", {
  ...swap,
  chosen: choice.doctor_id,
  when: choice.start_at,
  mode: "Online",
});
await login("care.manager");
assert(
  (await call("audit", rec)).history.some((r) => r.access_type === "copied"),
);
await call("logout");
await call("accounts", {}, true);
await call("signup", {
  username: "cw-test-only",
  password: "Test-example-only",
  identity: "cw-test-only",
  name: "Test Patient",
  birth: "2000-01-01",
});
await call("profile");
await call("logout");
console.log("PASS");
