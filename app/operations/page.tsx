"use client";
import { useEffect, useState } from "react";
import { Activity } from "lucide-react";

type Row = Record<string, string | number | boolean | null>;
type Tables = Record<string, Row[]>;
type Directory = {
  patients: Row[];
  doctors: Row[];
  cars: Row[];
  dates: Row[];
  graph: boolean;
  local: boolean;
};
const tabs = [
  "Patients",
  "Doctors",
  "Service areas",
  "Pickup planner",
  "Stored routes",
  "Alternatives",
  "Records",
];
function Table({
  title,
  rows,
  book,
}: {
  title: string;
  rows: Row[];
  book?: (row: Row) => void;
}) {
  const columns = Object.keys(rows[0] || {});
  return (
    <section className="paper">
      <h2>
        {title} <small>{rows.length}</small>
      </h2>
      {!rows.length ? (
        <p>No matching entries.</p>
      ) : (
        <div className="scroll">
          <table>
            <thead>
              <tr>
                {columns.map((c) => (
                  <th key={c}>{c.replaceAll("_", " ")}</th>
                ))}
                {book && <th>Online visit</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i}>
                  {columns.map((c) => {
                    const v =
                      r[c] === null || r[c] === undefined ? "—" : String(r[c]);
                    return (
                      <td key={c}>
                        {v.length > 85 ? (
                          <details>
                            <summary>Show value</summary>
                            <code>{v}</code>
                          </details>
                        ) : (
                          v
                        )}
                      </td>
                    );
                  })}
                  {book && (
                    <td>
                      <button onClick={() => book(r)}>Book</button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
export default function Workspace() {
  const [directory, setDirectory] = useState<Directory>();
  const [key, setKey] = useState(""),
    [password, setPassword] = useState("");
  const [tab, setTab] = useState(0),
    [patient, P] = useState("1"),
    [doctor, D] = useState("48");
  const [date, T] = useState("2026-12-01"),
    [area, A] = useState("15"),
    [car, C] = useState("26");
  const [group, G] = useState("15/11"),
    [refresh, R] = useState(0);
  const [error, E] = useState(""),
    [data, B] = useState<Tables>({}),
    [busy, L] = useState(true);
  const [message, M] = useState(""),
    [total, S] = useState<number>();
  const [visits, V] = useState<Row[]>([]),
    [groups, H] = useState<string[]>([]);
  async function request(
    task: string,
    args: Record<string, string>,
    signal?: AbortSignal,
    body?: Row,
  ) {
    const response = await fetch(
      "/api/workspace?" + new URLSearchParams({ task, ...args }),
      {
        signal,
        method: body ? "POST" : "GET",
        body: body ? JSON.stringify(body) : undefined,
        headers: {
          Authorization: "Bearer " + key,
          "Content-Type": "application/json",
        },
        cache: "no-store",
      },
    );
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error);
    return payload;
  }
  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    async function load() {
      L(true);
      E("");
      B({});
      S(undefined);
      if (!directory) {
        setDirectory(await request("directory", {}, signal));
        return;
      }
      const args = { patient, doctor, day: date, area, car };
      if (tab === 3) {
        const result = await request("groups", { day: date }, signal);
        const options = Array.from(
          new Set<string>(
            result.pickups.map((r: Row) => r.area_id + "/" + r.clinic_id),
          ),
        );
        H(options);
        if (!options.length) {
          B({ pickups: [] });
          return;
        }
        if (!options.includes(group)) {
          G(options[0]);
          return;
        }
        const [region, clinic] = group.split("/");
        const { metres, ...tables } = await request(
          "route",
          { ...args, area: region, clinic },
          signal,
        );
        S(metres);
        B(tables);
        return;
      }
      if (tab === 5) {
        const { appointments } = await request("patient", { patient }, signal);
        V(appointments);
        if (!appointments.length) {
          B({ appointments: [] });
          return;
        }
        if (!appointments.some((r: Row) => String(r.doctor_id) === doctor)) {
          D(String(appointments[0].doctor_id));
          return;
        }
      }
      const result = await request(
        [
          "patient",
          "doctor",
          "area",
          "groups",
          "stored",
          "alternatives",
          "records",
        ][tab],
        args,
        signal,
      );
      if (tab === 1)
        Object.assign(
          result,
          await request("available", { day: date }, signal),
        );
      if (!signal.aborted) B(result);
    }
    load()
      .catch((e) => {
        if (!signal.aborted) E(e.message);
      })
      .finally(() => {
        if (!signal.aborted) L(false);
      });
    return () => controller.abort();
  }, [directory, key, tab, patient, doctor, date, area, car, group, refresh]);
  async function book(row: Row) {
    if (
      !confirm(
        "Create an additional online appointment at " +
          row.start_at +
          " with " +
          row.full_name +
          "? Existing visits will stay scheduled.",
      )
    )
      return;
    try {
      const saved = await request("book", {}, undefined, {
        doctor: row.doctor_id,
        source: doctor,
        patient,
        day: date,
        start: row.start_at,
      });
      M(
        "Appointment #" +
          saved.id +
          " saved. Open Patients to see the booking.",
      );
      R((x) => x + 1);
    } catch (e) {
      E((e as Error).message);
    }
  }
  return (
    <div className="workspaceDb">
      <header>
        <strong>
          <Activity /> Careway
        </strong>
        <span>
          {directory
            ? directory.local
              ? "Local PostgreSQL · team data"
              : "PostgreSQL · operator"
            : "Clinic operations"}
        </span>
        <a href="/">Return to portal</a>
      </header>
      <div className="desk">
        <nav>
          {tabs.map((label, i) =>
            i === 6 && !directory?.local ? null : (
              <button
                key={label}
                aria-pressed={tab === i}
                onClick={() => {
                  setTab(i);
                  M("");
                }}
              >
                {label}
              </button>
            ),
          )}
        </nav>
        <h1>{tabs[tab]}</h1>
        {directory && (
          <>
            <div className="filters">
              {(tab === 0 || tab === 5 || tab === 6) && (
                <label>
                  Patient
                  <select value={patient} onChange={(e) => P(e.target.value)}>
                    {directory.patients.map((r) => (
                      <option
                        key={String(r.patient_id)}
                        value={String(r.patient_id)}
                      >
                        #{r.patient_id} · {r.full_name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {(tab === 1 || tab === 5) && (
                <label>
                  {tab === 5 ? "Previous doctor" : "Doctor"}
                  <select value={doctor} onChange={(e) => D(e.target.value)}>
                    {directory.doctors
                      .filter(
                        (d) =>
                          tab === 1 ||
                          visits.some((v) => v.doctor_id === d.doctor_id),
                      )
                      .map((r) => (
                        <option
                          key={String(r.doctor_id)}
                          value={String(r.doctor_id)}
                        >
                          #{r.doctor_id} · {r.full_name}
                        </option>
                      ))}
                  </select>
                </label>
              )}
              {[1, 2, 3, 5].includes(tab) && (
                <label>
                  Date in Taiwan
                  <input
                    type="date"
                    value={date}
                    onChange={(e) => T(e.target.value)}
                  />
                </label>
              )}
              {tab === 2 && (
                <label>
                  Area ID
                  <input
                    type="number"
                    min="1"
                    value={area}
                    onChange={(e) => A(e.target.value)}
                  />
                </label>
              )}
              {tab === 3 && (
                <label>
                  Area / clinic
                  <select value={group} onChange={(e) => G(e.target.value)}>
                    {groups.map((g) => (
                      <option key={g}>{g}</option>
                    ))}
                  </select>
                </label>
              )}
              {[3, 4].includes(tab) && (
                <label>
                  Patrol car
                  <select value={car} onChange={(e) => C(e.target.value)}>
                    {directory.cars.map((r) => (
                      <option
                        key={String(r.patrol_car_id)}
                        value={String(r.patrol_car_id)}
                      >
                        Car {r.patrol_car_id}
                        {r.is_available ? "" : " · unavailable"}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <button onClick={() => R((x) => x + 1)}>Refresh</button>
            </div>
            {tab === 6 && (
              <p>
                Released visits, consent, file metadata and historical access
                events from the team dataset. Original evidence files are
                unavailable.
              </p>
            )}
            {tab === 1 && (
              <p>
                Appointments cover all dates. Sessions and available doctors use
                the selected date.
              </p>
            )}
            {tab === 2 && (
              <p>
                Area workload for the selected day and traffic at 09:00 Taiwan
                time.
              </p>
            )}
            {tab === 3 && (
              <p>
                Preview from the selected car to each pickup and the clinic. The
                shortest straight-line order ignores road conditions, schedules,
                seats and current assignments. No dispatch changes are saved.
              </p>
            )}
            {tab === 4 && (
              <p>Latest saved trip for this vehicle, ordered by pickup stop.</p>
            )}
            {tab === 5 && (
              <p>
                {directory.graph ? "Apache AGE + SQL" : "SQL only"} · Same
                specialty and shared practice area. Free 30-minute online slots
                exclude doctor and patient conflicts. Booking adds a visit.
              </p>
            )}
          </>
        )}
        {error && <p role="alert">{error}</p>}
        {!directory && !busy && (
          <form
            className="filters"
            onSubmit={(e) => {
              e.preventDefault();
              setKey(password);
              R((x) => x + 1);
            }}
          >
            <label>
              Operator key
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
            <button>Connect</button>
          </form>
        )}
        {busy && <p role="status">Reading the database…</p>}
        {message && <p role="status">{message}</p>}
        {total !== undefined && <h2>{total.toLocaleString()} m total</h2>}
        {Object.entries(data).map(([name, rows]) => (
          <Table
            key={name}
            title={name === "doctors" ? "Available doctors" : name}
            rows={rows}
            book={name === "slots" ? book : undefined}
          />
        ))}
      </div>
    </div>
  );
}
