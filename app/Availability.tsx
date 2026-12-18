"use client";
import { useEffect, useState } from "react";
import "./availability.css";

type Slot = { day: string; t: string; car: number | null };
type Session = {
  day: string;
  s: string;
  e: string;
  kind: string;
  active: boolean;
};
type Props = {
  role: string;
  doctors: { doctor_id: number; full_name: string }[];
  patients: { patient_id: number; full_name: string }[];
  doctorId: number | null;
  patientId: number;
  mode: string;
  edit?: number;
  initial?: string;
  symptoms?: string;
  duration?: number;
  done?: () => void;
};
const today = () =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Taipei" }).format(
    new Date(),
  );
function shift(day: string, n: number) {
  const date = new Date(day + "T12:00Z");
  date.setUTCDate(date.getUTCDate() + n);
  return date.toISOString().slice(0, 10);
}
export function Availability({
  role,
  doctors,
  patients,
  doctorId,
  patientId,
  mode,
  edit,
  initial,
  symptoms = "",
  duration = 30,
  done,
}: Props) {
  const [minutes, lengthSet] = useState(duration),
    [reason, describe] = useState(symptoms);
  const self = role === "Doctor",
    manage = self && !done;
  const [choice, choose] = useState(doctorId),
    [person, setPerson] = useState(patientId);
  const doctor = self ? doctorId : choice || doctors[0]?.doctor_id;
  const patient =
    role === "Patient"
      ? patientId
      : done
        ? person || patients[0]?.patient_id
        : null;
  const [day, date] = useState(initial || today),
    [pickup, transport] = useState(!!done && mode === "Clinic pickup");
  const [revision, reload] = useState(0),
    [error, fail] = useState(""),
    [notice, say] = useState(""),
    [busy, wait] = useState(false);
  const [data, set] = useState<{
      key: string;
      slots: Slot[];
      sessions: Session[];
    }>(),
    [pick, select] = useState<Slot>();
  const start = shift(day, -((new Date(day + "T12:00Z").getUTCDay() + 6) % 7));
  const key =
    "?day=" +
    start +
    "&doctor=" +
    doctor +
    "&pickup=" +
    pickup +
    (patient ? "&patient=" + patient : "") +
    (edit ? "&edit=" + edit : "") +
    "&v=" +
    revision;
  const live =
    data?.key === key
      ? {
          ...data,
          slots: data.slots.filter((slot) => {
            if (minutes === 30) return true;
            const time = (t: string) =>
              Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
            return (
              data.slots.some(
                (other) =>
                  slot.day === other.day && time(other.t) === time(slot.t) + 30,
              ) &&
              data.sessions.some(
                (a) =>
                  a.day === slot.day &&
                  a.kind === "consultation" &&
                  time(a.s) <= time(slot.t) &&
                  time(a.e) >= time(slot.t) + 60,
              )
            );
          }),
        }
      : null;
  useEffect(() => {
    if (manage) return;
    const refresh = () => reload((x) => x + 1);
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [manage]);
  useEffect(() => {
    if (!doctor) return;
    const abort = new AbortController();
    fail("");
    select(undefined);
    fetch("/api/calendar" + key, { signal: abort.signal, cache: "no-store" })
      .then(async (r) => {
        const body = await r.json();
        if (!r.ok) throw Error(body.error);
        if (!abort.signal.aborted) set({ ...body, key });
      })
      .catch((e) => {
        if (!abort.signal.aborted) fail(e.message);
      });
    return () => abort.abort();
  }, [doctor, key]);
  async function save(action: string, fields: object) {
    wait(true);
    fail("");
    say("");
    try {
      const r = await fetch("/api/calendar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          role,
          doctor,
          patient,
          edit,
          pickup,
          minutes,
          symptoms: reason,
          action,
          ...fields,
        }),
      });
      const body = await r.json();
      if (!r.ok) throw Error(body.error);
      if (done) done();
      else {
        say(action === "add" ? "Schedule saved." : "Session removed.");
        reload((x) => x + 1);
      }
    } catch (e) {
      fail(e instanceof Error ? e.message : "Save failed");
    } finally {
      wait(false);
    }
  }
  return (
    <section className="cw-calendar form">
      <h2>
        {done
          ? edit
            ? "Reschedule visit"
            : "Book appointment"
          : manage
            ? "My weekly availability"
            : "Weekly availability"}
      </h2>
      <small>Asia/Taipei · 30-minute consultation slots</small>
      <fieldset disabled={busy || !doctor}>
        {!self && (
          <label>
            Doctor
            <select
              value={doctor || ""}
              onChange={(e) => choose(+e.target.value)}
            >
              {doctors.map((d) => (
                <option key={d.doctor_id} value={d.doctor_id}>
                  {d.full_name} · #{d.doctor_id}
                </option>
              ))}
            </select>
          </label>
        )}
        {done && role !== "Patient" && (
          <label>
            Patient
            <select
              disabled={!!edit}
              value={patient || ""}
              onChange={(e) => setPerson(+e.target.value)}
            >
              {patients.map((p) => (
                <option key={p.patient_id} value={p.patient_id}>
                  {p.full_name} · #{p.patient_id}
                </option>
              ))}
            </select>
          </label>
        )}
        {!manage && (
          <label>
            Appointment type
            <select
              value={String(pickup)}
              onChange={(e) => transport(e.target.value === "true")}
            >
              <option value="false">Online consultation</option>
              <option value="true">Clinic pickup</option>
            </select>
          </label>
        )}
        {done && (
          <>
            <label>
              Duration
              <select
                value={minutes}
                onChange={(e) => {
                  lengthSet(+e.target.value);
                  select(undefined);
                }}
              >
                <option value={30}>30 minutes</option>
                <option value={60}>60 minutes</option>
              </select>
            </label>
            <label>
              Symptoms or reason for visit
              <textarea
                maxLength={2000}
                value={reason}
                onChange={(e) => describe(e.target.value)}
              />
            </label>
            {pickup && (
              <small>
                Your saved location will be used for pickup. The manager will
                assign a car after booking.
              </small>
            )}
          </>
        )}
        <div className="cw-tools">
          <button onClick={() => date(shift(day, -7))}>Previous week</button>
          <input
            aria-label="Schedule date"
            type="date"
            value={day}
            onChange={(e) => {
              if (e.target.value) date(e.target.value);
            }}
          />
          <button onClick={() => date(shift(day, 7))}>Next week</button>
          <button onClick={() => date(today())}>Today</button>
          <button onClick={() => reload((x) => x + 1)}>Refresh</button>
        </div>
        {notice && <p role="status">{notice}</p>}
        {error && <p role="alert">{error}</p>}
        {!doctor ? (
          <p>Waiting for doctor directory…</p>
        ) : !live ? (
          !error && <p>Loading schedule…</p>
        ) : (
          <>
            {manage && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  save("add", {
                    day,
                    ...Object.fromEntries(new FormData(e.currentTarget)),
                  });
                }}
              >
                <strong>Add session · {day}</strong>
                <div className="cw-tools">
                  <label>
                    From
                    <input required type="time" name="s" defaultValue="09:00" />
                  </label>
                  <label>
                    Until
                    <input required type="time" name="e" defaultValue="12:00" />
                  </label>
                  <label>
                    Type
                    <select name="kind">
                      <option>consultation</option>
                      <option>emergency</option>
                    </select>
                  </label>
                  <label>
                    Weeks (including this week)
                    <input
                      required
                      type="number"
                      min="1"
                      max="12"
                      name="weeks"
                      defaultValue="1"
                    />
                  </label>
                  <button className="primary">Add session</button>
                </div>
              </form>
            )}
            {role !== "Patient" && !done && (
              <>
                <h3>Scheduled sessions</h3>
                {!live.sessions.length && <p>No sessions this week.</p>}
                {live.sessions.map((a) => (
                  <div className="cw-tools" key={a.day + a.s}>
                    {a.day} · {a.s.slice(0, 5)}–{a.e.slice(0, 5)} · {a.kind}
                    {!a.active && " · Doctor inactive"}
                    {manage && a.day >= today() && (
                      <button
                        onClick={() => {
                          if (window.confirm("Remove this dated session?"))
                            save("remove", { ...a, weeks: 1 });
                        }}
                      >
                        Remove
                      </button>
                    )}
                  </div>
                ))}
              </>
            )}
            <h3>Open times</h3>
            {!live.slots.length && (
              <p>
                No matching times this week. Try another week or appointment
                type.
              </p>
            )}
            {Array.from({ length: 7 }, (_, i) => shift(start, i)).map(
              (d, i) => (
                <div className="cw-row" key={d}>
                  <strong>
                    {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][i]}{" "}
                    {d.slice(5)}
                  </strong>
                  <div>
                    {live.slots
                      .filter((s) => s.day === d)
                      .map((s) =>
                        done ? (
                          <button
                            key={s.t}
                            aria-pressed={s === pick}
                            onClick={() => select(s)}
                          >
                            {s.t.slice(0, 5)}
                          </button>
                        ) : (
                          <span key={s.t}>{s.t.slice(0, 5)}</span>
                        ),
                      )}
                  </div>
                </div>
              ),
            )}
            {done ? (
              <>
                <p>
                  {pick
                    ? pick.day +
                      " · " +
                      pick.t.slice(0, 5) +
                      (pickup ? " · Clinic pickup" : " · Online")
                    : "Choose a time above."}
                </p>
                <button
                  className="primary"
                  disabled={!patient || !pick || !live.slots.includes(pick)}
                  onClick={() => pick && save("book", pick)}
                >
                  Confirm appointment
                </button>
              </>
            ) : (
              !self && (
                <p>To reserve a time, go to Appointments → Book appointment.</p>
              )
            )}
          </>
        )}
      </fieldset>
    </section>
  );
}
