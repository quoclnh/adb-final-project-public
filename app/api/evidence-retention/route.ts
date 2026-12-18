import { sql } from "kysely";
import { db } from "@/lib/db";

const reply = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
const actor = "Demo manager (unauthenticated)";
async function clear(ticket: string) {
  await db.transaction().execute(async (tx) => {
    const path = (
      await sql<{
        path: string;
      }>`select public.cw_retention_target(${ticket}::bigint) path`.execute(tx)
    ).rows[0].path;
    if (
      !path ||
      !/^\/api\/evidence\/[a-f0-9-]{36}\.(jpg|png|gif|webp|mp4|mov|webm)$/.test(
        path,
      )
    )
      throw Error("Invalid ticket");
    const { removeEvidence } = await import("@/lib/evidence-storage");
    await removeEvidence(path.slice("/api/evidence/".length));
    await sql`select public.cw_retention_finish(${ticket}::bigint,${actor})`.execute(
      tx,
    );
  });
}

export async function POST(req: Request) {
  const host = req.headers.get("host")?.toLowerCase();
  // Public classroom demo only. Origin checks do not authenticate individual managers.
  const origin = req.headers.get("origin");
  const local = !!host && /^(localhost|127[.]0[.]0[.]1|\[::1\])(:[0-9]+)?$/.test(host);
  const editable =
    (origin === "https://adb-careway.netlify.app" ||
      (local && origin === "http://" + host && process.env.NODE_ENV === "development")) &&
    req.headers.get("content-type")?.split(";")[0] === "application/json";
  const b = await req.json().catch(() => null);
  if (!b) return reply({ error: "Invalid request" }, 400);
  try {
    const page = Math.max(1, Number(b.page) || 1);
    if (b.action === "list") {
      const result =
        b.mode === "history"
          ? await sql<{
              data: unknown;
            }>`select public.cw_retention_history(${page}::int) data`.execute(
              db,
            )
          : await sql<{
              data: unknown;
            }>`select public.cw_retention_list(${b.mode}::text,${String(b.search || "").slice(0, 100)},${page}::int) data`.execute(
              db,
            );
      const data = result.rows[0].data as {
        rows: Record<string, unknown>[];
        today?: string;
        total: number;
      };
      if (editable) return reply({ ...data, editable: true });
      // Synthetic classroom metadata only. No storage paths, free text or account identifiers.
      const fields =
        b.mode === "history"
          ? ["id", "rid", "eno", "occurred", "action", "old_end", "new_end"]
          : [
              "rid",
              "eno",
              "kind",
              "patient",
              "patient_id",
              "doctor",
              "recorded",
              "stored",
              "bytes",
              "until_day",
              "due",
            ];
      return reply({
        editable: false,
        total: data.total,
        today: data.today,
        rows: data.rows.map((row) =>
          Object.fromEntries(fields.map((k) => [k, row[k]])),
        ),
      });
    }
    if (!editable) return reply({ error: "Public demo is read-only." }, 403);
    let ticket: string | null;
    if (b.action === "retry" && b.confirm === "RETRY " + b.ticket)
      ticket = b.ticket;
    else {
      if (
        !["delete", "extend", "external"].includes(b.action) ||
        (b.action === "external" && b.externalChecked !== true)
      )
        return reply({ error: "Check the decision and confirmation." }, 400);
      ticket = (
        await sql<{
          ticket: string | null;
        }>`select public.cw_retention_decide(${b.rid}::int,${b.eno}::int,${b.version},${b.until_day}::date,${b.action},${b.date || null}::date,${b.reason},${actor},${b.confirm})::text ticket`.execute(
          db,
        )
      ).rows[0].ticket;
    }
    if (ticket) {
      try {
        await clear(ticket);
      } catch {
        return reply({
          message:
            "Storage cleanup unconfirmed. Check the pending queue and retry manually after checking OCI.",
        });
      }
    }
    return reply({
      message:
        b.action === "extend"
          ? "Retention extended."
          : ticket
            ? "Evidence removed. Storage cleanup acknowledged."
            : "External removal recorded. Metadata removed.",
    });
  } catch (e) {
    const code = (e as { code?: string }).code;
    console.error("Retention operation", code);
    return reply(
      {
        error:
          code === "42883"
            ? "Install evidence_retention.sql in the app database."
            : code === "P0001"
              ? "Protected or changed evidence, or invalid confirmation. Refresh and review."
              : "Could not confirm this operation. Refresh and check history before retrying.",
      },
      409,
    );
  }
}

