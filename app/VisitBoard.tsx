"use client";
import { useEffect, useRef, useState } from "react";
import {
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  FileImage,
  MapPin,
  Stethoscope,
  X,
} from "lucide-react";
import "./visits.css";
import { DispatchMap, type Coordinates } from "./DispatchMap";
import { PatrolCarCoverageMap, type PatrolCarCoverageArea } from "./PatrolCarCoverageMap";
export type Visit = {
  id: number;
  day: string;
  time: string;
  ended: string;
  status: string;
  patientId: number;
  doctorId: number;
  patient: string;
  doctor: string;
  mode: string;
  car: number | null;
  stage: string;
  priority: number;
  address: string;
  clinic: string;
  symptoms: string;
  route: number | null;
  changed: string;
  consents: string[];
};
type Row = {
  appointment_id: number;
  patient_id: number;
  doctor_id: number;
  patient_name: string;
  doctor_name: string;
  scheduled_start: string;
  scheduled_end: string;
  status: string;
  pickup: boolean;
  patrol_car_id: number | null;
  stage: string;
  priority: number;
  address: string;
  clinic: string;
  symptoms: string;
  route_id: number | null;
  changed_at: string;
  consents: string[];
};
const stages: Record<string, string> = {
  waiting: "Awaiting car",
  assigned: "Car assigned",
  approved: "Route approved",
  transport: "In transit",
  arrived: "At clinic",
  online: "Online",
  completed: "Completed",
};
export const label = (v: Visit) =>
  (stages[v.stage] || v.status || "Scheduled") +
  (v.car ? " · Car " + v.car : "");
async function api(url: string, body?: object) {
  const r = await fetch(
    url,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : { cache: "no-store" },
  );
  const data = await r.json();
  if (!r.ok) throw Error(data.error || "Could not reach Careway");
  return data;
}
function useRows<T>(url: string, revision: number, interval = 0) {
  const [state, set] = useState<{ url: string; rows: T[]; error: string }>();
  useEffect(() => {
    let active = true,
      pending = false;
    async function load() {
      if (!url || pending) return;
      pending = true;
      try {
        const rows = await api(url);
        if (active) set({ url, rows, error: "" });
      } catch (e) {
        if (active) set({ url, rows: [], error: (e as Error).message });
      } finally {
        pending = false;
      }
    }
    load();
    const timer = interval ? window.setInterval(load, interval) : undefined;
    window.addEventListener("focus", load);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", load);
    };
  }, [url, revision, interval]);
  return state?.url === url
    ? { ...state, loading: false }
    : { rows: [] as T[], error: "", loading: !!url };
}
export function useVisits(
  role: string,
  pi: number,
  doctor: number | null,
  revision: number,
) {
  // Manager and Admin pages show no list from this hook; without this check
  // they downloaded every appointment in the database every 8 seconds.
  const url =
    (role === "Doctor" && !doctor) || role === "Manager" || role === "Admin"
      ? ""
      : "/api/calendar?visits=1" +
        (role === "Patient"
          ? "&patient=" + pi
          : role === "Doctor"
            ? "&doctor=" + doctor
            : "");
  const { rows, error, loading } = useRows<Row>(url, revision, 8000);
  const visits: Visit[] = rows.map((r) => ({
    id: r.appointment_id,
    patientId: r.patient_id,
    doctorId: r.doctor_id,
    patient: r.patient_name,
    doctor: r.doctor_name,
    day: r.scheduled_start.split(" ")[0],
    time: r.scheduled_start.slice(11, 16),
    ended: r.scheduled_end,
    status: r.status,
    mode: r.pickup ? "Clinic pickup" : "Online consultation",
    car: r.patrol_car_id,
    stage: r.stage,
    priority: r.priority,
    address: r.address,
    clinic: r.clinic,
    symptoms: r.symptoms,
    route: r.route_id,
    changed: r.changed_at,
    consents: r.consents,
  }));
  return { visits, error, loading };
}
type Car = {
  car_id: number;
  area_id: number;
  metres: number;
  crew: string;
  available: boolean;
  longitude: number;
  latitude: number;
};
type RecordRow = {
  id: number;
  appointment_id?: number | null;
  patient: string;
  doctor: string;
  day: string;
  symptoms: string;
  diagnosis: string;
  treatment: string;
  secret: boolean;
  reason: string;
  agreements?: { kind: string; by: string; date: string }[];
  files?: { kind: string; number: number; size: number; date: string }[];
};
type Props = {
  role: string;
  actor: number;
  revision: number;
  refresh: () => void;
};
export function useFleet(role: string, revision: number) {
  return useRows<Car>(
    ["Admin", "Manager"].includes(role)
      ? "/api/pickup?fleet=1&role=" + role
      : "",
    revision,
  );
}
export function Fleet({ cars }: { cars: Car[] }) {
  const [q, search] = useState("");
  const [selectedCarId, setSelectedCarId] = useState<number | null>(null);
  const [coverage, setCoverage] = useState<PatrolCarCoverageArea[]>([]);
  const [visibleAreaIds, setVisibleAreaIds] = useState<number[]>([]);
  const [coverageDay, setCoverageDay] = useState("");
  const [coverageLoading, setCoverageLoading] = useState(false);
  const [coverageError, setCoverageError] = useState("");
  const coverageController = useRef<AbortController | null>(null);
  const closeCoverage = () => {
    coverageController.current?.abort();
    coverageController.current = null;
    setSelectedCarId(null);
    setCoverage([]);
    setVisibleAreaIds([]);
    setCoverageDay("");
    setCoverageError("");
    setCoverageLoading(false);
  };

  const loadCoverage = async (carId: number, day: string) => {
    coverageController.current?.abort();
    const controller = new AbortController();
    coverageController.current = controller;
    setCoverageError("");
    setCoverageLoading(true);
    try {
      const params = new URLSearchParams();
      if (day) params.set("day", day);
      const response = await fetch(
        `/api/patrol-cars/${carId}/coverage?${params}`,
        {
        signal: controller.signal,
        },
      );
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || "Unable to load patrol car coverage");
      }
      if (!controller.signal.aborted) {
        setCoverage(result as PatrolCarCoverageArea[]);
        const selectedDay = response.headers.get("X-Operation-Day");
        if (selectedDay) {
          if (!day) setCoverageDay(selectedDay);
        }
      }
    } catch (error) {
      if (
        !controller.signal.aborted &&
        error instanceof Error &&
        error.name !== "AbortError"
      ) {
        setCoverageError(error.message);
      }
    } finally {
      if (!controller.signal.aborted) setCoverageLoading(false);
    }
  };

  const selectCar = (carId: number) => {
    coverageController.current?.abort();
    if (selectedCarId === carId) {
      closeCoverage();
      return;
    }
    setSelectedCarId(carId);
    setCoverage([]);
    setVisibleAreaIds([]);
    setCoverageDay("");
    void loadCoverage(carId, "");
  };

  const selectCoverageDay = (day: string) => {
    setCoverageDay(day);
    setCoverage([]);
    setVisibleAreaIds([]);
    if (selectedCarId !== null) void loadCoverage(selectedCarId, day);
  };

  useEffect(() => () => coverageController.current?.abort(), []);
  useEffect(() => {
    if (selectedCarId === null) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeCoverage();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [selectedCarId]);

  return (
    <section className="panel live">
      <h2>Patrol cars · {cars.length}</h2>
      <input
        aria-label="Search patrol cars"
        placeholder="Car number or crew name"
        value={q}
        onChange={(e) => search(e.target.value)}
      />
      <div className="fleet">
        {cars
          .filter((c) =>
            ("Car " + c.car_id + " " + c.crew)
              .toLowerCase()
              .includes(q.toLowerCase()),
          )
          .map((c) => (
            <div key={c.car_id}>
              <button
                type="button"
                className={`entry fleetCar ${!c.available ? "unavailable" : ""}`}
                aria-haspopup="dialog"
                aria-expanded={selectedCarId === c.car_id}
                onClick={() => void selectCar(c.car_id)}
              >
                <strong>
                  Car {c.car_id} · {c.available ? "In service" : "Unavailable"}
                </strong>
                <small>{c.crew || "No available crew"}</small>
              </button>
            </div>
          ))}
      </div>
      {selectedCarId !== null && (
        <div
          className="fleetCoverageBackdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeCoverage();
          }}
        >
          <section
            className="fleetCoverageDialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="fleetCoverageTitle"
          >
            <header className="fleetCoverageHeader">
              <h3 id="fleetCoverageTitle">Patrol car {selectedCarId} coverage</h3>
              <button type="button" onClick={closeCoverage} aria-label="Close coverage details">
                <X size={20} aria-hidden="true" />
              </button>
            </header>
            <div className="fleetCoverageBody" aria-live="polite">
              <label className="fleetCoverageDate">
                Coverage date
                <input
                  type="date"
                  value={coverageDay}
                  onChange={(event) => selectCoverageDay(event.target.value)}
                />
              </label>
              {coverageLoading && <p role="status">Loading coverage areas…</p>}
              {coverageError && <p role="alert">{coverageError}</p>}
              {!coverageLoading && !coverageError && !coverage.length && (
                <p>No coverage areas scheduled for the current demo day.</p>
              )}
              {!coverageLoading && !coverageError && coverage.length > 0 && (
                <>
                  <PatrolCarCoverageMap
                    areas={coverage}
                    carId={selectedCarId}
                    visibleAreaIds={visibleAreaIds}
                  />
                  {coverage.map((area) => (
                    <label
                      className="fleetCoverageAreaOption"
                      key={`${area.operation_day}-${area.area_id}`}
                    >
                      <input
                        type="checkbox"
                        checked={visibleAreaIds.includes(area.area_id)}
                        onChange={(event) => {
                          setVisibleAreaIds((current) =>
                            event.target.checked
                              ? [...current, area.area_id]
                              : current.filter((id) => id !== area.area_id),
                          );
                        }}
                      />
                      <span>
                        <strong>Covered area: Area #{area.area_id}</strong>
                        <br />
                        {area.operation_day} · {area.start_hour.slice(0, 5)}–
                        {area.end_hour.slice(0, 5)}
                      </span>
                    </label>
                  ))}
                </>
              )}
            </div>
          </section>
        </div>
      )}
    </section>
  );
}
function endpoint(role: string, actor: number) {
  return "/api/pickup?role=" + role + "&id=" + actor;
}
// search by appointment ID; "#9010", "9010" and "90" all match appointment 9010
function matchesAppointment(r: RecordRow, search: string) {
  const wanted = search.replace(/^#/, "").trim();
  if (!wanted) return true;
  return r.appointment_id != null && String(r.appointment_id).includes(wanted);
}

export function History({
  role,
  actor,
  revision,
  refresh,
  compact = false,
  search = "",
}: Props & { compact?: boolean; search?: string }) {
  const url = endpoint(role, actor);
  const { rows, loading, error } = useRows<RecordRow>(
    role === "Admin" || (role === "Doctor" && !actor) ? "" : url + "&records=1",
    revision,
    15000,
  );
  const [limit, more] = useState(15),
    [problem, fail] = useState("");
  return (
    <div className="live">
      {error || problem ? (
        <p role="alert">{error || problem}</p>
      ) : loading ? (
        "Loading records…"
      ) : !rows.length ? (
        "No medical records yet."
      ) : null}
      {search.trim() && !rows.some((r) => matchesAppointment(r, search)) && !loading && (
        <p>No record matches appointment #{search.replace(/^#/, "").trim()}.</p>
      )}
      {rows.filter((r) => matchesAppointment(r, search)).slice(0, compact ? 3 : limit).map((r) => (
        <details
          className="entry recordCard"
          key={r.id}
          onToggle={(e) => {
            if (e.currentTarget.open && role !== "Manager")
              api(url, { action: "view", visit: r.id }).catch((e) =>
                fail(e.message),
              );
          }}
        >
          <summary className="recordCardSummary">
            {r.appointment_id != null && <span className="recordCardAppointment">#{r.appointment_id}</span>}
            <span className="recordCardDate"><CalendarDays size={16} aria-hidden="true" />{r.day}</span>
            <span className="recordCardPeople">
              <span><Stethoscope size={15} aria-hidden="true" />{r.doctor}</span>
            </span>
            {r.secret && <span className="recordRestricted">Restricted</span>}
            <ChevronDown className="recordCardChevron" size={18} aria-hidden="true" />
          </summary>
          <div className="recordCardBody">
            <section className="recordSection">
              <h3><ClipboardList size={16} aria-hidden="true" />Visit summary</h3>
              <div className="recordSummaryGrid">
                <div><span>Symptoms</span><p>{r.symptoms || "Not recorded"}</p></div>
                {r.secret && role === "Patient" ? (
                  <div className="recordWide"><span>Diagnosis and treatment</span>
                    <p role="status">This result is confidential. Please meet your doctor in person to receive it.</p></div>
                ) : (
                  <>
                    <div><span>Diagnosis</span><p>{r.diagnosis || "Not recorded"}</p></div>
                    <div className="recordWide"><span>Treatment</span><p>{r.treatment || "Not recorded"}</p></div>
                  </>
                )}
              </div>
            </section>
            {!!r.agreements?.length && <section className="recordSection">
              <h3>Consents</h3>
              <div className="recordTagList">{r.agreements.map((c) => (
                <span className="recordTag" key={c.kind}>{c.kind} · {c.by} · {c.date}</span>
              ))}</div>
            </section>}
            {!!r.files?.length && <section className="recordSection">
              <h3><FileImage size={16} aria-hidden="true" />Evidence on file</h3>
              <div className="recordEvidenceList">{r.files.map((f) => (
                <div className="recordEvidenceItem" key={f.number}>
                  <strong>Evidence #{f.number} · {f.kind}</strong>
                  <span>{f.size} bytes · {f.date}</span>
                </div>
              ))}</div>
            </section>}
            {role === "Patient" && <RecordMedia patientId={actor} recordId={r.id} />}
          {r.secret && role === "Doctor" && (
            <section className="recordSection recordPrivateSection">
              <h3>Restricted information</h3>
              <p>{r.reason || "No private reason provided."}</p>
              <button
                type="button"
                className="recordReleaseButton"
                onClick={async () => {
                  if (confirm("Release this diagnosis to the patient?"))
                    try {
                      await api(url, { action: "release", visit: r.id });
                      fail("");
                      refresh();
                    } catch (e) {
                      fail((e as Error).message);
                    }
                }}
              >
                Release diagnosis
              </button>
            </section>
          )}
          </div>
        </details>
      ))}
      {!compact && rows.length > limit && (
        <button className="recordShowMore" type="button" onClick={() => more(limit + 20)}>Show more records</button>
      )}
    </div>
  );
}
function Actions({ visit: v, role, actor, refresh }: Props & { visit: Visit }) {
  const url = endpoint(role, actor);
  const [busy, wait] = useState(false),
    [error, fail] = useState(""),
    [revision, renew] = useState(0),
    [secret, hide] = useState(false);
  const manager = role === "Manager",
    doctor = role === "Doctor";
  const cars = useRows<Car>(manager ? url + "&visit=" + v.id : "", revision);
  const [chosen, chooseCar] = useState(0);
  const selected = cars.rows.some((c) => c.car_id === chosen) ? chosen : 0;
  const location = useRows<Coordinates>(
    manager ? url + "&visit=" + v.id + "&location=" + v.patientId : "",
    revision,
  );
  async function act(action: string, data: object = {}) {
    wait(true);
    fail("");
    try {
      await api(url, {
        action,
        visit: v.id,
        data: { ...data, version: v.changed },
      });
      refresh();
    } catch (e) {
      fail((e as Error).message);
      renew((x) => x + 1);
    } finally {
      wait(false);
    }
  }
  return (
    <fieldset className="liveActions" disabled={busy}>
      <header className="visitActionHeader">
        <div className="visitActionPerson">
          <span className="visitBoardEyebrow">Selected appointment #{v.id}</span>
          <strong>{manager ? "Transport assignment" : doctor ? "Consultation" : "Transport update"}</strong>
          <small>{v.patient} · {v.doctor}</small>
        </div>
        <span className="visitStageBadge">{label(v)}</span>
      </header>
      <div className="visitActionFacts">
        {v.address && <div><MapPin size={17} aria-hidden="true"/><span><b>Pickup</b><small>{v.address} → {v.clinic}{v.route ? ` · Route #${v.route}` : ""}</small></span></div>}
      </div>
      {manager && (
        <section className="visitActionSection">
          <div className="visitActionSectionHeading">
            <span className="visitActionStep">1</span>
            <div><h4>Assign transport</h4><p>Choose an eligible patrol car for this pickup.</p></div>
          </div>
          <form
            className="visitAssignmentForm"
            key={revision}
            onSubmit={(e) => {
              e.preventDefault();
              act("assign", Object.fromEntries(new FormData(e.currentTarget)));
            }}
          >
            <label>
              Priority
              <select name="priority" defaultValue={v.priority || 1}>
                {["Normal", "Elevated", "High", "Urgent", "Critical"].map(
                  (t, i) => (
                    <option value={i + 1} key={t}>
                      {i + 1} · {t}
                    </option>
                  ),
                )}
              </select>
            </label>
            <label>
              Patrol car · nearest first
              <select
                required
                name="car"
                value={selected || ""}
                onChange={(e) => chooseCar(Number(e.target.value))}
              >
                <option value="">Choose an available car</option>
                {cars.rows.map((c) => (
                  <option value={c.car_id} key={c.car_id}>
                    Car {c.car_id} · {(c.metres / 1000).toFixed(2)} km ·{" "}
                    {c.crew} · Area {c.area_id}
                  </option>
                ))}
              </select>
            </label>
            <small>
              {cars.loading
                ? "Checking coverage…"
                : cars.error ||
                  (!cars.rows.length
                    ? "No eligible cars. Check patient location, graph coverage, crew and schedules."
                    : "Straight-line distance from the car to the patient.")}
            </small>
            <DispatchMap
              patient={location.rows[0]}
              cars={cars.rows}
              selected={
                selected ||
                (cars.rows.some((c) => c.car_id === v.car) ? v.car || 0 : 0)
              }
              choose={chooseCar}
              notice={
                location.loading
                  ? "Loading pickup…"
                  : location.error
                    ? "Could not load pickup coordinates."
                    : ""
              }
            />
            <div>
              <button type="button" onClick={() => renew((x) => x + 1)}>
                Refresh cars
              </button>{" "}
              <button className="primary" disabled={!cars.rows.length}>
                {v.car ? "Reassign car" : "Assign car"}
              </button>
            </div>
          </form>
          {v.stage === "assigned" && <div className="visitNextStep">
            <div className="visitActionSectionHeading">
              <span className="visitActionStep">2</span>
              <div><h4>Review route</h4><p>Confirm the route before dispatch.</p></div>
            </div>
            <button className="primary" type="button" onClick={() => act("approve")}>
              Approve route for Car {v.car}
            </button>
          </div>}
        </section>
      )}
      {role === "Admin" && (v.stage === "approved" || v.stage === "transport") && (
        <section className="visitActionSection">
          <div className="visitActionSectionHeading">
            <span className="visitActionStep">Next</span>
            <div><h4>Transport progress</h4><p>Update the visit status at the appropriate handoff.</p></div>
          </div>
          {v.stage === "approved" && <button className="primary" type="button" onClick={() => act("pickup")}>Record pickup</button>}
          {v.stage === "transport" && <button className="primary" type="button" onClick={() => act("arrive")}>Record clinic arrival</button>}
        </section>
      )}
      {doctor && <p>Consent · {v.consents?.join(", ") || "None recorded"}</p>}
      {doctor && (
        <form
          className="visitDoctorForm"
          onSubmit={(e) => {
            e.preventDefault();
            act("finish", Object.fromEntries(new FormData(e.currentTarget)));
          }}
        >
          <div className="visitActionSectionHeading">
            <span className="visitActionStep">Next</span>
            <div><h4>Consultation record</h4><p>Complete the visit notes and submit to finish this consultation.</p></div>
          </div>
          <label>
            Symptoms
            <textarea
              aria-label="Symptoms"
              name="symptoms"
              required
              defaultValue={v.symptoms || ""}
            />
          </label>
          <label>
            Diagnosis
            <input required name="diagnosis" />
          </label>
          <label>
            Treatment provided
            <textarea name="treatment" required />
          </label>
          {v.stage === "online" && (
            <label>
              <input type="checkbox" required name="verified" /> Patient
              identity verified
            </label>
          )}
          <label>
            <input
              type="checkbox"
              name="secret"
              checked={secret}
              onChange={(e) => hide(e.target.checked)}
            />{" "}
            Restrict diagnosis to treating doctor
          </label>
          {secret && (
            <label>
              Private reason
              <input required name="reason" />
            </label>
          )}
          <button className="primary">Save record and complete visit</button>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
    </fieldset>
  );
}
export function VisitBoard(props: Props & { visits: Visit[]; page: string }) {
  const { role, visits, page } = props;
  const [selected, choose] = useState(0),
    [q, search] = useState("");
  const queue = visits
    .filter((v) =>
      (role === "Doctor"
        ? ["online", "arrived"]
        : role === "Manager"
          ? ["waiting", "assigned", "approved"]
          : ["approved", "transport"]
      ).includes(v.stage),
    )
    .filter((v) =>
      [v.patient, v.doctor, v.day, v.id, v.car]
        .join(" ")
        .toLowerCase()
        .includes(q.toLowerCase()),
    );
  const current = queue.find((v) => v.id === selected) || queue[0];
  useEffect(() => {
    if (current && current.id !== selected) choose(current.id);
  }, [current, selected]);
  if (!current && !q && page === "Overview") return null;
  return (
    <section className="panel live visitBoardPanel">
      <header className="visitBoardHeader">
        <div>
          <span className="visitBoardEyebrow">Care operations</span>
          <h2>
        {role === "Doctor"
          ? "Consultations"
          : role === "Manager"
            ? "Assign pickup cars"
            : "Transport queue"}{" "}
          </h2>
          <p>Review the queue, select a visit, and continue with the next care step.</p>
        </div>
        <span className="visitBoardCount">{queue.length} {queue.length === 1 ? "visit" : "visits"}</span>
      </header>
      {!current && !q ? (
        <p className="visitBoardEmpty">No visits awaiting action.</p>
      ) : (
        <>
          <div className="visitBoardControls">
            <label>
              <span>Find a visit</span>
              <input
                aria-label="Search appointments"
                placeholder="Patient, doctor, date or number"
                value={q}
                onChange={(e) => search(e.target.value)}
              />
            </label>
          </div>
          {queue.length > 0 && <div className="visitBoardList" role="group" aria-label="Visits awaiting action">
            {queue.map((visit) => {
              const date = new Date(`${visit.day}T12:00:00`);
              const month = date.toLocaleDateString("en-US", { month: "short" });
              const day = date.toLocaleDateString("en-US", { day: "numeric" });
              return <button
                type="button"
                key={visit.id}
                className="visitBoardRow"
                aria-pressed={current?.id === visit.id}
                aria-label={`Select appointment ${visit.id} for ${visit.patient}`}
                onClick={() => choose(visit.id)}
              >
                <span className="datebox visitBoardDatebox" aria-hidden="true">
                  <small>{month}</small>
                  <b>{day}</b>
                </span>
                <span className="vinfo visitBoardRowInfo">
                  <strong>{visit.patient}</strong>
                  <small>Appointment #{visit.id} · {visit.mode}</small>
                  <small>{visit.doctor} · {visit.time} · {visit.status}</small>
                </span>
                <span className="visitBoardRowChevron" aria-hidden="true"><ChevronDown size={19}/></span>
              </button>
            })}
          </div>}
          {current ? (
            <Actions
              key={current.id + ":" + current.stage + ":" + current.car}
              {...props}
              visit={current}
            />
          ) : (
            <p>No matching visits.</p>
          )}
        </>
      )}
    </section>
  );
}

export function ConsentButtons({
  visit,
  refresh,
}: {
  visit: Visit;
  refresh: () => void;
}) {
  const [message, fail] = useState("");
  return (
    <div>
      {["diagnosis", "recording"].map((kind) =>
        visit.consents?.includes(kind) ? (
          <small key={kind}> {kind} consent given </small>
        ) : (
          <button
            key={kind}
            onClick={async () => {
              if (
                !confirm(
                  "Give " +
                    kind +
                    " consent for appointment #" +
                    visit.id +
                    "?",
                )
              )
                return;
              try {
                await api(endpoint("Patient", visit.patientId), {
                  action: "consent",
                  visit: visit.id,
                  data: { kind },
                });
                refresh();
              } catch (e) {
                fail((e as Error).message);
              }
            }}
          >
            Give {kind} consent
          </button>
        ),
      )}
      {message && <p role="alert">{message}</p>}
    </div>
  );
}
export function AuditTrail({ role }: { role: string }) {
  const { rows, error, loading } = useRows<{
    record_id: number;
    actor: string;
    action: string;
    viewed_at: string;
  }>(endpoint(role, 0) + "&logs=1", 0, 12000);
  const [query, search] = useState("");
  const [page, setPage] = useState(1);
  const pageSize = 10;
  const filteredRows = rows.filter((row) =>
    [row.record_id, row.actor]
      .join(" ")
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  const pageCount = Math.ceil(filteredRows.length / pageSize);
  const currentPage = Math.min(page, Math.max(pageCount, 1));
  const visibleRows = filteredRows.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize,
  );
  return (
    <section className="live">
      {error ? (
        <p role="alert">{error}</p>
      ) : loading ? (
        "Loading access records…"
      ) : !rows.length ? (
        "No access recorded."
      ) : (
        <>
          <input
            aria-label="Search medical record access by record ID or actor"
            className="accessSearch"
            placeholder="Search by record ID or actor"
            value={query}
            onChange={(e) => {
              search(e.target.value);
              setPage(1);
            }}
          />
          {visibleRows.length ? (
            <div className="accessTableScroll">
              <table className="accessTable">
                <thead>
                  <tr>
                    <th>Record</th>
                    <th>Actor</th>
                    <th>Action</th>
                    <th>Viewed at</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleRows.map((r, i) => (
                    <tr key={`${r.record_id}-${r.viewed_at}-${i}`}>
                      <td>#{r.record_id}</td>
                      <td>{r.actor}</td>
                      <td>{r.action}</td>
                      <td>{r.viewed_at}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p>No access records match your search.</p>
          )}
          {pageCount > 1 && (
            <nav className="accessPagination" aria-label="Access log pagination">
              <button
                className="accessPageButton"
                type="button"
                disabled={currentPage === 1}
                aria-label="Previous page"
                title="Previous page"
                onClick={() => setPage(currentPage - 1)}
              >
                <ChevronLeft size={18} aria-hidden="true" />
              </button>
              <span>
                Page {currentPage} of {pageCount}
              </span>
              <button
                className="accessPageButton"
                type="button"
                disabled={currentPage === pageCount}
                aria-label="Next page"
                title="Next page"
                onClick={() => setPage(currentPage + 1)}
              >
                <ChevronRight size={18} aria-hidden="true" />
              </button>
            </nav>
          )}
        </>
      )}
    </section>
  );
}

type Media = { kind: "image" | "video"; label: string; url: string };

// Two buttons on a patient medical record: the patient's own uploads and the doctor's files
function RecordMedia({ patientId, recordId }: { patientId: number; recordId: number }) {
  const [media, setMedia] = useState<{ request: Media[]; doctor: Media[]; doctorSecret?: boolean } | null>(null);
  const [open, setOpen] = useState<"request" | "doctor" | null>(null);
  const [problem, setProblem] = useState("");
  const [loading, setLoading] = useState(false);

  async function show(which: "request" | "doctor") {
    if (open === which) return setOpen(null);
    setProblem("");
    if (!media) {
      setLoading(true);
      try {
        const response = await fetch(
          `/api/patients/${patientId}/medical-records/${recordId}/media`,
          { cache: "no-store" },
        );
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Unable to load pictures and videos.");
        setMedia(result);
      } catch (e) {
        setProblem((e as Error).message);
        return;
      } finally {
        setLoading(false);
      }
    }
    setOpen(which);
  }

  const items = media && open ? media[open] : [];
  return (
    <section className="recordMedia">
      <header className="recordMediaHeader">
        <div>
          <h3><FileImage size={17} aria-hidden="true" />Pictures &amp; videos</h3>
          <p>Browse files attached to this medical record.</p>
        </div>
        {open && <button className="recordMediaClose" type="button" onClick={() => setOpen(null)}>Close</button>}
      </header>
      <div className="recordMediaTabs" role="group" aria-label="Choose whose media to view">
        <button className={`recordMediaTab ${open === "request" ? "active" : ""}`} type="button" aria-pressed={open === "request"} disabled={loading} onClick={() => void show("request")}>
          <span>My pictures and videos</span>
          {media && <small>{media.request.length}</small>}
        </button>
        <button className={`recordMediaTab ${open === "doctor" ? "active" : ""}`} type="button" aria-pressed={open === "doctor"} disabled={loading} onClick={() => void show("doctor")}>
          <span>Doctor&apos;s pictures and videos</span>
          {media && <small>{media.doctor.length}</small>}
        </button>
      </div>
      {problem && <p className="recordMediaError" role="alert">{problem}</p>}
      {loading && <p className="recordMediaLoading" role="status">Loading pictures and videos…</p>}
      {open === "doctor" && !loading && media?.doctorSecret && (
        <p className="recordMediaEmpty" role="status">
          This result is confidential. Please meet your doctor in person to see the doctor&apos;s pictures and videos.
        </p>
      )}
      {open && !loading && !items.length && !(open === "doctor" && media?.doctorSecret) && (
        <p className="recordMediaEmpty">
          {open === "request"
            ? "You did not upload a picture or video with this request."
            : "The doctor did not add pictures or videos to this record."}
        </p>
      )}
      {open && items.length > 0 && (
        <div className="recordMediaGrid">
          {items.map((m) => (
            <figure className="recordMediaItem" key={m.url}>
              <div className="recordMediaPreview">
                {m.kind === "video" ? (
                  <video src={m.url} controls preload="metadata" aria-label={m.label} />
                ) : (
                  <a href={m.url} target="_blank" rel="noreferrer" aria-label={`Open full-size image: ${m.label}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={m.url} alt={m.label} />
                  </a>
                )}
              </div>
              <figcaption><span className="recordMediaType">{m.kind}</span><span>{m.label}</span></figcaption>
            </figure>
          ))}
        </div>
      )}
    </section>
  );
}
