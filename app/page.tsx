"use client";
import { useState, useEffect } from "react";
import {
  Activity,
  ArrowRight,
  LogOut,
  ShieldCheck,
  CalendarDays,
  Navigation,
  Stethoscope,
  FolderHeart,
  Users,
  Settings,
  MapPin,
  Car,
  KeyRound,
} from "lucide-react";
import spatial from "@/lib/spatial.json";
import defaults from "@/lib/defaults.json";
import "./portal.css";
const nav: any = {
  Visits: [
    CalendarDays,
    "pdam",
    "Appointments",
    "appointments",
    "",
    "Assign pickup car",
    "assign",
    "appointment_id car",
    "Schedule & priority",
    "status",
    "appointment_id priority status",
    "Cancel visit",
    "cancel",
    "appointment_id",
  ],
  Booking: [
    CalendarDays,
    "pam",
    "Find available times",
    "slots",
    "patient_id doctor_id day mode",
    "Change time",
    "retime",
    "appointment_id day mode",
    "Find alternatives",
    "alternatives",
    "appointment_id day mode",
  ],
  Consent: [
    ShieldCheck,
    "p",
    "Consent before a visit",
    "consent",
    "appointment_id kind agree",
    "Consent to recording for a released record",
    "agreeRecord",
    "medical_record_id agree",
  ],
  Patients: [Users, "dam", "Directory", "directory", ""],
  Profile: [
    Users,
    "pdm",
    "Patient details",
    "profile",
    "patient_id",
    "Edit contact details",
    "editProfile",
    "phone email address contact emergency lon lat",
    "Save emergency point",
    "location",
    "location_no lon lat",
    "Remove emergency point",
    "removeLocation",
    "location_no",
    "Add condition",
    "condition",
    "patient_id disease_id",
    "Start treatment",
    "treatment",
    "patient_id treatment",
    "Update treatment",
    "changeTreatment",
    "patient_id treatment_id treatment ongoing",
  ],
  Practice: [
    Stethoscope,
    "d",
    "My schedule and clinic",
    "practice",
    "day until",
    "Set weekly session",
    "schedule",
    "day start end kind weeks until",
  ],
  Records: [
    FolderHeart,
    "pdm",
    "Consultation history",
    "records",
    "patient_id remote",
    "Sign consultation",
    "createRecord",
    "appointment_id verified symptoms diagnosis provided secret reason",
    "Update record",
    "editRecord",
    "medical_record_id symptoms diagnosis provided",
    "Release diagnosis",
    "release",
    "medical_record_id",
  ],
  Evidence: [
    ShieldCheck,
    "pdm",
    "Download verified file",
    "download",
    "medical_record_id evidence_no",
    "Verify integrity",
    "verify",
    "medical_record_id evidence_no file",
    "Upload evidence",
    "upload",
    "medical_record_id recorded file",
  ],
  Audit: [
    ShieldCheck,
    "dm",
    "Review access history",
    "audit",
    "medical_record_id",
  ],
  Fleet: [
    Car,
    "am",
    "Car details",
    "fleet",
    "car",
    "Update car",
    "vehicle",
    "car available lon lat",
    "Crew availability",
    "crew",
    "car crew_member_id available",
    "Equipment availability",
    "equipment",
    "car equipment_id available",
    "Operating hours",
    "hours",
    "car day hours weeks",
    "Area coverage",
    "coverage",
    "car day area_id start end weeks",
  ],
  Traffic: [
    Navigation,
    "am",
    "Traffic conditions",
    "traffic",
    "",
    "Record an incident",
    "incident",
    "condition_type road_section minutes from_time to_time",
  ],
  Trips: [
    Navigation,
    "am",
    "Find pickup groups",
    "groups",
    "day",
    "Plan pickups",
    "plan",
    "day area_id clinic_id car departure seats speed",
    "Saved routes",
    "plans",
    "car",
  ],
  Spatial: [MapPin, "am", "Spatial queries", "spatial", ""],
  Accounts: [
    Users,
    "m",
    "Account directory",
    "accounts",
    "",
    "Classroom sign-in code",
    "classCode",
    "user_id",
    "Enable or disable account",
    "toggle",
    "user_id",
  ],
  Settings: [Settings, "pdam", "Change password", "password", "password"],
};
const permission: any = {
  assign: "am",
  status: "dam",
  cancel: "pam",
  editProfile: "p",
  location: "p",
  removeLocation: "p",
  condition: "d",
  treatment: "d",
  changeTreatment: "d",
  createRecord: "d",
  release: "d",
  editRecord: "d",
  verify: "dm",
  upload: "d",
};
const initial: any = {
  ...defaults,
  appointment_id: 516,
  car: 26,
  departure: "00:00",
  speed: 35,
  seats: 8,
  until: "2026-12-31",
  start: "09:00",
  end: "12:00",
  medical_record_id: "",
  location_no: 1,
  evidence_no: 1,
  priority: 1,
  hours: 8,
  minutes: 15,
  road_section: "LINESTRING(120.997 24.795,121.000 24.795)",
  mode: "Online",
  weeks: 1,
  available: "true",
  ongoing: "true",
  status: "Scheduled",
  condition_type: "heavy traffic",
  name: Object.keys(spatial)[0],
  remote: "no",
  secret: "no",
};
const tips: any = {
  Visits:
    "Select an appointment row to reuse its ID. Dates are shown in Taiwan time.",
  Booking:
    "Pick a free half hour or use an existing appointment ID to search for another doctor with the same specialty and practice area. Replacing a visit cancels the original and requires fresh consent.",
  Consent:
    "Give diagnosis consent before consultation. Recording is optional and separate. Confirm only if you agree to the selected use.",
  Records:
    "Choose a row to reuse its ID. Secret visits and their attachments are visible only to the treating doctor.",
  Evidence:
    "Use the record ID and evidence number from Records. Files from the original dataset may have metadata only.",
  Trips:
    "Group by date, area and clinic. Estimates use straight lines, assumed speed and traffic at departure. Check vehicle assignments and schedules before dispatch.",
  Profile:
    "Select a row to reuse its ID. Locations use longitude, then latitude (WGS 84).",
  Practice:
    "Repeats are saved as dated sessions. Use the same start time to update a session.",
  Spatial:
    "Run any of the 29 PostGIS queries. Distances are in metres. Empty optional filters are ignored.",
  Fleet:
    "Save operating hours before assigning coverage. Weekly repeats create dated entries.",
  Audit: "Leave the record ID empty for all authorized records.",
  Patients: "Select a patient to use their ID in other tabs.",
  Settings:
    "Changing your password replaces the classroom code for this account.",
};
const human = (s: string) =>
  s
    .replaceAll("_", " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/^./, (m) => m.toUpperCase());
async function api(action: string, data: any = {}) {
  const res = await fetch("/api/care", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...data, action }),
  });
  const body = await res.json();
  if (!res.ok) throw Error(body.error);
  return body;
}
function PathView({ rows }: { rows: any[] }) {
  const points = rows.flatMap(
    (r) =>
      r.path
        ?.match(/-?[\d.]+ -?[\d.]+/g)
        ?.map((s: string) => s.split(" ").map(Number)) || [],
  );
  if (!points.length) return null;
  const scale = (n: number, i: number) => {
    const vals = points.map((v) => v[i]);
    return (
      (n - Math.min(...vals)) / (Math.max(...vals) - Math.min(...vals) || 1)
    );
  };
  const line = points.map(([x, y]) => [
    30 + scale(x, 0) * 540,
    210 - scale(y, 1) * 180,
  ]);
  return (
    <svg
      viewBox="0 0 600 240"
      role="img"
      aria-label="Pickup order diagram"
      className="cw-path"
    >
      <polyline
        points={line.join(" ")}
        fill="none"
        stroke="#098574"
        strokeWidth="3"
      />
      {line.map(([x, y], i) =>
        i > 0 && i % 2 === 0 ? null : (
          <g key={i}>
            <circle cx={x} cy={y} r="13" fill="#14394b" />
            <text
              x={x}
              y={y + 4}
              fill="white"
              fontSize="11"
              textAnchor="middle"
            >
              {i === 0 ? "Car" : i === line.length - 1 ? "End" : (i + 1) / 2}
            </text>
          </g>
        ),
      )}
    </svg>
  );
}
function Grid({ name, rows, choose, book }: any) {
  const [filter, F] = useState(""),
    [page, P] = useState(0);
  const cols = Object.keys(rows[0] || {}),
    shown = rows.filter((r: any) =>
      JSON.stringify(r).toLowerCase().includes(filter.toLowerCase()),
    );
  return (
    <section className="cw-card">
      <div className="cw-row">
        <h2>
          {human(name)} <small>{shown.length}</small>
        </h2>
        {rows.length > 8 && (
          <input
            placeholder="Search rows"
            value={filter}
            onChange={(e) => {
              F(e.target.value);
              P(0);
            }}
          />
        )}
      </div>
      {name === "legs" && <PathView rows={rows} />}
      {!shown.length ? (
        <p>No matching entries.</p>
      ) : (
        <div className="cw-scroll">
          <table>
            <thead>
              <tr>
                {name === "slots" && <th>Action</th>}
                {cols.map((k) => (
                  <th key={k}>{human(k)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown
                .slice(page * 15, page * 15 + 15)
                .map((r: any, i: number) => (
                  <tr key={i} onClick={() => choose(r)}>
                    {name === "slots" && (
                      <td>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            book(r);
                          }}
                        >
                          {book.label}
                        </button>
                      </td>
                    )}
                    {cols.map((k) => (
                      <td key={k}>
                        {r[k] == null
                          ? "—"
                          : typeof r[k] === "object"
                            ? JSON.stringify(r[k])
                            : String(r[k])}
                      </td>
                    ))}
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      )}
      {shown.length > 15 && (
        <div className="cw-row">
          <button disabled={!page} onClick={() => P(page - 1)}>
            Previous
          </button>
          {page + 1} / {Math.ceil(shown.length / 15)}
          <button
            disabled={(page + 1) * 15 >= shown.length}
            onClick={() => P(page + 1)}
          >
            Next
          </button>
        </div>
      )}
    </section>
  );
}
export default function Portal() {
  const [u, U] = useState<any>(),
    [tab, T] = useState("Visits"),
    [op, O] = useState("appointments"),
    [v, V] = useState<any>(initial),
    [result, B] = useState<any>({}),
    [busy, L] = useState(false),
    [message, M] = useState(""),
    [error, E] = useState(""),
    [signup, S] = useState(false),
    [serial, N] = useState(0);
  const role = u?.role?.[0],
    ops = (t: string) =>
      nav[t].slice(2).reduce((ar: any[], s: string, i: number, z: string[]) => {
        if (
          i % 3 === 0 &&
          (!permission[z[i + 1]] || permission[z[i + 1]].includes(role))
        )
          ar.push([s, z[i + 1], z[i + 2]]);
        return ar;
      }, []);
  async function run(action: string, data: any = v) {
    if (busy) return;
    L(true);
    M("");
    E("");
    try {
      const b = await api(action, {
        ...data,
        file: ["upload", "verify"].includes(action) ? data.file : undefined,
        password: ["login", "signup", "password"].includes(action)
          ? data.password
          : undefined,
      });
      if (action === "password") V({ ...v, password: "" });
      if (["login", "signup", "logout"].includes(action)) {
        const user = (await api("me")).user;
        U(user);
        V(initial);
        B({});
        T("Visits");
        O("appointments");
        S(false);
        if (user) B(await api("appointments"));
      } else if (b.download) {
        const link = document.createElement("a");
        link.href = "data:" + b.mime + ";base64," + b.download;
        link.download =
          "evidence-" +
          data.medical_record_id +
          "-" +
          data.evidence_no +
          "." +
          b.mime.split("/")[1];
        link.click();
        M("Integrity verified. Download requested.");
      } else {
        B(b);
        N((n) => n + 1);
        if (
          ![
            "classCode",
            "appointments",
            "slots",
            "alternatives",
            "retime",
            "directory",
            "profile",
            "records",
            "audit",
            "fleet",
            "groups",
            "plan",
            "plans",
            "accounts",
            "traffic",
            "spatial",
            "practice",
            "verify",
          ].includes(action)
        )
          M("Saved to this laptop.");
        if (b.saved)
          V({ ...v, medical_record_id: b.saved[0].medical_record_id });
        if (action === "profile" && b.profile?.[0]) {
          const p = b.profile[0];
          V({
            ...v,
            phone: p.contact_phone,
            email: p.contact_email,
            address: p.current_address,
            contact: p.emergency_contact_name,
            emergency: p.emergency_contact_phone,
            lon: p.lon,
            lat: p.lat,
          });
        }
      }
    } catch (e: any) {
      E(e.message);
      if (e.message.includes("sign in again")) U(null);
    } finally {
      L(false);
    }
  }
  useEffect(() => {
    api("me")
      .then((r) => {
        U(r.user);
        if (r.user) run("appointments");
      })
      .catch((e) => {
        E(e.message);
        U(null);
      });
  }, []);
  function change(t: string, o = ops(t)[0][1]) {
    T(t);
    O(o);
    E("");
    M("");
    B({});
    const next = {
      ...v,
      ...(o === "vehicle" ? { lon: "", lat: "" } : {}),
      agree: "",
      verified: "",
      ...(o === "spatial"
        ? {
            doctor_id: v.doctor_id || 48,
            lon: v.lon || 120.99,
            lat: v.lat || 24.8,
          }
        : {}),
      kind: o === "schedule" ? "consultation" : "diagnosis",
      file: null,
      password: "",
      ...(o === "slots" ? { doctor_id: "" } : {}),
    };
    V(next);
    if (
      [
        "appointments",
        "profile",
        "practice",
        "directory",
        "accounts",
        "traffic",
        "fleet",
        "groups",
        "plans",
        "audit",
        "records",
      ].includes(o)
    )
      run(o, next);
  }
  const book = Object.assign(
    (row: any) => {
      const alt = ["alternatives", "retime"].includes(op);
      if (
        confirm(
          (alt ? "Replace this appointment with" : "Book") +
            " " +
            row.full_name +
            " · " +
            row.start_at +
            " · " +
            v.mode +
            "?",
        )
      )
        run(op === "retime" ? "move" : alt ? "replace" : "book", {
          ...v,
          when: row.start_at,
          chosen: row.doctor_id,
        });
    },
    { label: ["alternatives", "retime"].includes(op) ? "Replace" : "Book" },
  );
  const brand = (
    <div className="cw-brand">
      <Activity /> Careway
    </div>
  );
  if (u === undefined) return <div className="cw">Opening Careway…</div>;
  if (!u)
    return (
      <div className="cw cw-auth">
        <div>
          {brand}
          <h1>Care in one place.</h1>
          <p>Appointments, consultations and clinic transport.</p>
          <p>Local teaching database · Taiwan</p>
        </div>
        <form
          className="cw-card"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              signup ? "signup" : "login",
              Object.fromEntries(new FormData(e.currentTarget)),
            );
          }}
        >
          <KeyRound />
          <h2>{signup ? "Create a patient account" : "Sign in"}</h2>
          {(signup
            ? ["name", "identity", "birth", "username", "password"]
            : ["username", "password"]
          ).map((k) => (
            <label key={k}>
              {(
                {
                  name: "Full name",
                  identity: "Identity number",
                  birth: "Date of birth",
                } as any
              )[k] || human(k)}
              <input
                required
                type={
                  k === "password"
                    ? "password"
                    : k === "birth"
                      ? "date"
                      : "text"
                }
                name={k}
              />
            </label>
          ))}
          <button disabled={busy}>
            {signup ? "Create account" : "Continue"} <ArrowRight size={15} />
          </button>
          <button type="button" className="cw-link" onClick={() => S(!signup)}>
            {signup ? "Return to sign in" : "Register as a patient"}
          </button>
          {error && <p role="alert">{error}</p>}
          <p>
            Classroom users: patient1, doctor48, care.dispatch or care.manager.
            Use your account’s code printed in the launch terminal. Use
            fictional data only.
          </p>
          <a href="/demo">Open separate browser demo</a>
        </form>
      </div>
    );
  const fields: string[] =
    op === "spatial"
      ? ["name", ...spatial[v.name]]
      : ops(tab)
          .find((r: any) => r[1] === op)[2]
          .split(" ")
          .filter(Boolean);
  const options: any = {
    mode: ["Online", "Pickup"],
    kind:
      op === "schedule"
        ? ["consultation", "emergency"]
        : ["diagnosis", "recording"],
    agree: ["", "yes"],
    verified: ["", "yes"],
    secret: ["no", "yes"],
    remote: ["no", "yes"],
    available: ["true", "false"],
    ongoing: ["true", "false"],
    weeks: [1, 4, 8, 12],
    condition_type: ["heavy traffic", "accident", "roadblock"],
    status: ["Requested", "Scheduled", "In progress", "Completed"],
    name: Object.keys(spatial),
  };
  const labels: any = {
    remote: "Remote visits only",
    kind: op === "schedule" ? "Session type" : "Consent type",
    verified: "I verified patient identity",
    agree: "I agree to this use",
    secret: "Keep diagnosis confidential",
    provided: "Treatment provided",
    speed: "Speed (km/h)",
    name: "PostGIS query",
    file: op === "verify" ? "Optional comparison file" : "Evidence file",
    recorded: "Recorded at (Taiwan)",
    contact: "Emergency contact",
    emergency: "Emergency phone",
    until: "Show through",
    password: "New password",
    doctor_id: "Doctor ID (optional)",
  };
  function field(k: string) {
    const type =
      k === "password"
        ? "password"
        : k === "file"
          ? "file"
          : ["start", "end", "departure"].includes(k)
            ? "time"
            : ["day", "until"].includes(k)
              ? "date"
              : ["recorded", "at_time", "from_time", "to_time"].includes(k)
                ? "datetime-local"
                : "text";
    const optional =
      [
        "route_id",
        "equipment_type",
        "reason",
        "phone",
        "email",
        "address",
        "contact",
        "emergency",
        "doctor_id",
      ].includes(k) ||
      (op === "verify" && k === "file") ||
      op === "audit" ||
      (["vehicle", "editProfile"].includes(op) && ["lon", "lat"].includes(k)) ||
      (op === "incident" && ["minutes", "to_time"].includes(k));
    const update = (value: any) => {
      V({ ...v, [k]: value });
      if (["slots", "alternatives", "retime", "plan", "classCode"].includes(op))
        B({});
    };
    return (
      <label key={k}>
        {labels[k] || human(k)}
        {options[k] ? (
          <select
            required
            value={v[k] ?? ""}
            onChange={(e) => update(e.target.value)}
          >
            {options[k].map((s: any) => (
              <option value={s} key={s}>
                {s === "" ? "Choose…" : human(String(s))}
              </option>
            ))}
          </select>
        ) : type === "file" ? (
          <input
            type="file"
            required={!optional}
            accept="image/png,image/jpeg,video/mp4"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              if (f.size > 5242880) {
                E("Maximum 5 MB");
                e.target.value = "";
                return;
              }
              const reader = new FileReader();
              reader.onload = () => update(String(reader.result).split(",")[1]);
              reader.readAsDataURL(f);
            }}
          />
        ) : (
          <input
            required={!optional}
            step={type === "datetime-local" ? 1 : undefined}
            type={type}
            value={v[k] ?? ""}
            onChange={(e) => update(e.target.value)}
          />
        )}
      </label>
    );
  }
  return (
    <div className="cw cw-app">
      <div className="cw-side">
        {brand}
        <div className="cw-links">
          {Object.entries(nav)
            .filter(([, r]: any) => r[1].includes(role))
            .map(([t, [Icon]]: any) => (
              <button
                key={t}
                disabled={busy}
                aria-current={tab === t}
                onClick={() => change(t)}
              >
                <Icon size={17} />
                {t}
              </button>
            ))}
        </div>
        {role === "m" && <a href="/operations">Query console ↗</a>}
        <button onClick={() => run("logout", {})}>
          <LogOut size={16} /> Sign out
        </button>
      </div>
      <div className="cw-main">
        <div className="cw-row">
          <h1>{tab}</h1>
          <span>
            {human(u.role)} · {u.username}
          </span>
        </div>
        <p>{tips[tab] || "Local teaching dataset · Taiwan time"}</p>
        <section className="cw-card">
          <div className="cw-tabs">
            {ops(tab).map(([label, id]: any) => (
              <button
                key={id}
                disabled={busy}
                aria-current={op === id}
                onClick={() => change(tab, id)}
              >
                {label}
              </button>
            ))}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (
                [
                  "assign",
                  "cancel",
                  "release",
                  "toggle",
                  "createRecord",
                  "removeLocation",
                ].includes(op) &&
                !confirm("Confirm this action for the selected ID?")
              )
                return;
              run(op);
            }}
          >
            {fields
              .filter(
                (k) =>
                  !(role === "p" && k === "patient_id") &&
                  (k !== "reason" || v.secret === "yes"),
              )
              .map(field)}
            <button disabled={busy}>
              {busy
                ? "Working…"
                : (
                    {
                      slots: "Find times",
                      alternatives: "Find matches",
                      createRecord: "Sign & save",
                      consent: "Give consent",
                      spatial: "Run query",
                      plan: "Calculate",
                      cancel: "Cancel appointment",
                      upload: "Upload",
                      release: "Release diagnosis",
                    } as any
                  )[op] ||
                  ([
                    "appointments",
                    "audit",
                    "groups",
                    "traffic",
                    "directory",
                    "accounts",
                    "profile",
                    "records",
                    "fleet",
                    "practice",
                    "plans",
                  ].includes(op)
                    ? "Refresh"
                    : human(op))}
            </button>
            {op === "plan" && result.legs && (
              <button
                type="button"
                disabled={busy}
                onClick={() => run("savePlan")}
              >
                Save plan
              </button>
            )}
          </form>
        </section>
        {error && <p role="alert">{error}</p>}
        {message && <p role="status">{message}</p>}
        {Object.entries(result).map(([name, rows]) => (
          <Grid
            key={name + serial}
            name={name}
            rows={rows}
            book={book}
            choose={(r: any) => {
              const ids = Object.fromEntries(
                Object.entries(r).filter(
                  ([k, n]) =>
                    n != null &&
                    (k.endsWith("_id") ||
                      ["evidence_no", "location_no", "priority"].includes(k)),
                ),
              );
              V({
                ...v,
                ...ids,
                ...(r.patrol_car_id ? { car: r.patrol_car_id } : {}),
              });
              M(
                Object.entries(ids)
                  .map(([k, n]) => human(k) + " " + n)
                  .join(" · "),
              );
            }}
          />
        ))}
      </div>
    </div>
  );
}
