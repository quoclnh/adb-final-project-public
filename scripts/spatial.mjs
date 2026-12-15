import pg from "pg";
import fs from "node:fs";
const read = (n) => JSON.parse(fs.readFileSync("lib/" + n + ".json"));
const d = read("defaults"),
  c = new pg.Client("postgres://postgres@127.0.0.1:55439/postgres");
await c.connect();
for (const [name, fields] of Object.entries(read("spatial"))) {
  try {
    const part = fs
      .readFileSync("database/queries/spatial.sql", "utf8")
      .split(/^-- name: /m)
      .find((s) => s.split(/\r?\n/)[0] === name);
    console.log(
      name,
      (
        await c.query(
          part.slice(part.indexOf("\n")),
          fields.map((f) => d[f] || null),
        )
      ).rowCount,
    );
  } catch (e) {
    console.log("FAIL", name, e.message);
    process.exitCode = 1;
  }
}
console.log(
  (
    await c.query(
      "select a.appointment_id,a.doctor_id,a.patient_id,a.status,u.is_active from appointment a join app_user u using(patient_id) where a.patient_id=1",
    )
  ).rows,
);
await c.end();
