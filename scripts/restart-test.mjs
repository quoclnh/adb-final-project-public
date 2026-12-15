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
await login("care.manager");
assert((await call("plans", { car: 26 })).plans.length);
const { evidence } = await call("records", { patient_id: 1 });
const rec = evidence.find((r) => r.file_available);
assert(rec);
assert.equal((await call("verify", rec)).integrity[0].result, "Verified");
await call("logout");
await call("login", {
  username: "cw-test-only",
  password: "Test-example-only",
});
await call("logout");
console.log("Restart PASS");
