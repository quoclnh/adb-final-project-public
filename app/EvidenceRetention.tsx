"use client";
import { useEffect, useState } from "react";
import s from "./EvidenceRetention.module.css";
type FileRow = {
  rid: number;
  eno: number;
  patient: string;
  patient_id: number;
  doctor: string;
  kind: string;
  recorded: string;
  stored: string;
  until_day: string;
  bytes: number;
  digest: string;
  path: string;
  version: string;
  managed: boolean;
  due: boolean;
};
type Decision = {
  rid: number;
  eno: number;
  actor: string;
  occurred: string;
  action: string;
  old_end: string;
  new_end: string;
  reason: string;
  id: number;
  digest: string;
};
type Result = {
  editable: boolean;
  today: string;
  total: number;
  rows: (Decision | FileRow)[];
  pending?: { ticket: string; rid: number; eno: number }[];
};
const stamp = (v: string) => v.slice(0, 19).replace("T", " ");
export default function EvidenceRetention() {
  const [data, setData] = useState<Result>(),
    [busy, setBusy] = useState(true),
    [note, setNote] = useState("");
  const [q, setQ] = useState({ mode: "all", search: "", page: 1 });
  const [decisionModes, setDecisionModes] = useState<
    Record<string, "extend" | "remove">
  >({});
  async function run(next = q, decision?: object) {
    setBusy(true);
    setNote("");
    async function post(body: object) {
      const r = await fetch("/api/evidence-retention", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      });
      const result = await r.json();
      if (!r.ok) throw Error(result.error);
      return result;
    }
    try {
      if (decision) {
        const result = await post(decision);
        setNote(result.message);
      }
      const result = await post({ ...next, action: "list" });
      setData(result);
      setQ(next);
    } catch (e) {
      setNote(
        e instanceof Error ? e.message : "Check the connection and refresh.",
      );
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/evidence-retention", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "list",
        mode: "all",
        page: 1,
        search: "",
      }),
      signal: controller.signal,
    })
      .then(async (r) => {
        const result = await r.json();
        if (!r.ok) throw Error(result.error);
        if (!controller.signal.aborted) setData(result);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setNote(e.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false);
      });
    return () => controller.abort();
  }, []);
  return (
    <section className={"panel " + s.wrap}>
      <h2>Medical evidence</h2>
      <p>
        Oldest recordings first · Taipei time. Each file stays until a manager
        chooses to remove it. Retention includes the date shown.
      </p>
      <div role="status">{busy ? "Working…" : note}</div>
      {!data ? (
        !busy && <button onClick={() => run()}>Retry</button>
      ) : (
        <fieldset disabled={busy}>
          {!data.editable && <p>Public demo · View only</p>}
          {data.pending?.map((t) => (
            <p key={t.ticket}>
              Storage pending · #{t.rid}/{t.eno}{" "}
              <button
                className={s.danger}
                onClick={() => {
                  if (
                    window.confirm(
                      "Retry permanent removal of the OCI object for #" +
                        t.rid +
                        "/" +
                        t.eno +
                        "?",
                    )
                  )
                    run(q, {
                      action: "retry",
                      ticket: t.ticket,
                      confirm: "RETRY " + t.ticket,
                    });
                }}
              >
                Retry storage removal
              </button>
            </p>
          ))}
          <div className={s.bar}>
            {Object.entries({
              all: "All evidence",
              due: "Ready for review",
              soon: "Ends within 30 days",
              history: "Decision history",
            }).map(([mode, label]) => (
              <button
                key={mode}
                aria-pressed={mode === q.mode}
                onClick={() => run({ mode, search: "", page: 1 })}
              >
                {label}
              </button>
            ))}
            <button onClick={() => run()}>Refresh</button>
          </div>
          {q.mode !== "history" && (
            <form
              key={q.mode}
              className={s.bar}
              onSubmit={(e) => {
                e.preventDefault();
                run({
                  ...q,
                  page: 1,
                  search: String(
                    new FormData(e.currentTarget).get("search"),
                  ).trim(),
                });
              }}
            >
              <input
                name="search"
                type="search"
                aria-label="Search evidence"
                placeholder="Patient, doctor, record number or type"
                defaultValue={q.search}
              />
              <button>Search</button>
            </form>
          )}
          <p>
            {data.total} matching entries{" "}
            {data.today && " · Reviewed as of " + data.today}
          </p>
          {!data.rows.length && <p>No entries on this page.</p>}
          {data.rows.map((f) => {
            const id = f.rid + "/" + f.eno;
            const decisionMode = decisionModes[id];
            if ("action" in f)
              return (
                <article key={f.id}>
                  <strong>
                    #{id} · {f.action}
                  </strong>
                  <p>
                    {stamp(f.occurred)} · {f.actor || "Manager"} · {f.old_end}
                    {f.new_end && " → " + f.new_end}
                  </p>
                  {f.reason}
                  {f.digest && <small>SHA-256 · {f.digest}</small>}
                </article>
              );
            return (
              <article key={id + f.version}>
                <div className={s.line}>
                  <strong>
                    {f.patient} · {f.kind} #{id}
                  </strong>
                  <b className={f.due ? s.due : s.keep}>
                    {f.due ? "Ready for review" : "Protected"} · Keep through{" "}
                    {f.until_day}
                  </b>
                </div>
                <p>
                  Recorded {stamp(f.recorded)} · Dr. {f.doctor}
                </p>
                <details>
                  <summary>
                    File details{data.editable && f.due ? " and decision" : ""}
                  </summary>
                  <p>
                    Patient #{f.patient_id} · Stored {stamp(f.stored)} ·{" "}
                    {f.bytes.toLocaleString()} bytes
                  </p>
                  <small>{f.path}</small>
                  {f.digest && <small>SHA-256 · {f.digest}</small>}
                  {data.editable && f.due && (
                    <>
                      <div className={s.bar} aria-label={`Choose a decision for ${id}`}>
                        <button
                          type="button"
                          className={s.extend}
                          aria-pressed={decisionMode === "extend"}
                          onClick={() =>
                            setDecisionModes((current) => ({
                              ...current,
                              [id]: "extend",
                            }))
                          }
                        >
                          Extend retention
                        </button>
                        <button
                          type="button"
                          className={s.remove}
                          aria-pressed={decisionMode === "remove"}
                          onClick={() =>
                            setDecisionModes((current) => ({
                              ...current,
                              [id]: "remove",
                            }))
                          }
                        >
                          Remove
                        </button>
                      </div>
                      {decisionMode && <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          const form = new FormData(e.currentTarget);
                          const deleting = decisionMode === "remove";
                          const action = deleting
                            ? f.managed
                              ? "delete"
                              : "external"
                            : "extend";
                          const date = String(form.get("date") || "");
                          if (!deleting && date <= data.today)
                            return window.alert("Choose a future date.");
                          if (deleting && form.get("confirm") !== "DELETE " + id)
                            return window.alert("Type DELETE " + id);
                          if (deleting && !f.managed && !form.has("external"))
                            return window.alert(
                              "Confirm external removal first.",
                            );
                          if (
                            !window.confirm(
                              deleting
                                ? "Permanently remove " +
                                    id +
                                    (f.managed
                                      ? " and its OCI file?"
                                      : " from the database?")
                                : "Keep " + id + " through " + date + "?",
                            )
                          )
                            return;
                          run(
                            { ...q, page: 1 },
                            {
                              action,
                              rid: f.rid,
                              eno: f.eno,
                              version: f.version,
                              until_day: f.until_day,
                              reason: form.get("reason"),
                              confirm: form.get("confirm"),
                              date: deleting ? null : date,
                              externalChecked: form.has("external"),
                            },
                          );
                        }}
                      >
                      <label>
                        Decision reason
                        <input
                          name="reason"
                          required
                          minLength={3}
                          maxLength={500}
                        />
                      </label>
                      {decisionMode === "extend" ? (
                        <label>
                          New keep-through date
                          <input
                            name="date"
                            type="date"
                            min={data.today}
                            required
                          />
                        </label>
                      ) : (
                        <>
                          <p>
                            Confirm no continuing hold applies. Deletion cannot
                            be undone.
                          </p>
                          {!f.managed && (
                            <label>
                              <input name="external" type="checkbox" /> I
                              verified this legacy file was removed externally
                              or has no stored object. Only metadata will be
                              deleted.
                            </label>
                          )}
                          <label>
                            Type DELETE {id}
                            <input name="confirm" autoComplete="off" required />
                          </label>
                        </>
                      )}
                      <button
                        type="submit"
                        className={decisionMode === "remove" ? s.remove : s.extend}
                      >
                        {decisionMode === "remove"
                          ? f.managed
                            ? "Delete evidence"
                            : "Remove verified legacy entry"
                          : "Extend retention"}
                      </button>
                    </form>}
                    </>
                  )}
                </details>
              </article>
            );
          })}
          <div className={s.bar}>
            <button
              disabled={q.page === 1}
              onClick={() => run({ ...q, page: q.page - 1 })}
            >
              Previous
            </button>
            Page {q.page}
            <button
              disabled={q.page * 15 >= data.total}
              onClick={() => run({ ...q, page: q.page + 1 })}
            >
              Next
            </button>
          </div>
        </fieldset>
      )}
    </section>
  );
}
