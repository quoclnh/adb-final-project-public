import { sql } from "kysely";
import { db } from "@/lib/db";
import { NextRequest, NextResponse } from "next/server";

const json = NextResponse.json;
function id(x: unknown) {
  if (
    !Number.isSafeInteger(Number(x)) ||
    Number(x) < 1 ||
    Number(x) > 2147483647
  )
    throw new TypeError();
  return Number(x);
}
function failure(e: unknown) {
  const err = e as { code?: string; message?: string };
  if (e instanceof TypeError || err.code?.startsWith("22"))
    return json({ error: "Check the date, time and IDs." }, { status: 400 });
  if (err.code === "P0001" || err.code?.startsWith("23"))
    return json(
      {
        error:
          err.code === "P0001"
            ? err.message
            : "Schedule conflict. Refresh and check all selected weeks.",
      },
      { status: 409 },
    );
  console.error("Calendar API", err.code);
  return json(
    {
      error:
        "Calendar unavailable. Check the database connection and SQL installation.",
    },
    { status: 503 },
  );
}
export async function GET(req: NextRequest) {
  try {
    const q = req.nextUrl.searchParams;
    const patient = q.has("patient") ? id(q.get("patient")) : null;
    const doctor = q.has("doctor") ? id(q.get("doctor")) : null;
    if (q.has("visits"))
      return json(
        (
          await sql`select * from cw_live_calendar(${patient}::int,${doctor}::int)`.execute(
            db,
          )
        ).rows,
      );
    if (!doctor || !q.get("day")) throw new TypeError();
    const day = q.get("day"),
      edit = q.has("edit") ? id(q.get("edit")) : null;
    const sessions =
      await sql`select * from cw_sessions(${doctor}::int,${day}::date)`.execute(
        db,
      );
    const slots =
      await sql`select * from cw_slots(${doctor}::int,${day}::date,${patient}::int,${edit}::int,false)`.execute(
        db,
      );
    return json({ sessions: sessions.rows, slots: slots.rows });
  } catch (e) {
    return failure(e);
  }
}
// Demo workspace. The role selector is not a verified session.
export async function POST(req: NextRequest) {
  try {
    const b = await req.json();
    if (b.action === "cancel") {
      return json(
        { error: "Use the visit cancellation action." },
        { status: 400 },
      );
    } else if (
      b.action === "book" &&
      typeof b.pickup === "boolean" &&
      b.day &&
      b.t
    ) {
      await sql`select cw_book_visit(${id(b.doctor)}::int,${id(b.patient)}::int,${b.day}::date,${b.t}::time,${b.edit ? id(b.edit) : null}::int,${b.pickup}::boolean,${id(b.minutes)}::int,${String(b.symptoms || "")}::text)`.execute(
        db,
      );
    } else if (
      ["add", "remove"].includes(b.action) &&
      b.role === "Doctor" &&
      b.day &&
      b.s &&
      b.e &&
      ["consultation", "emergency"].includes(b.kind)
    ) {
      await sql`select cw_session_change(${id(b.doctor)}::int,${b.day}::date,${b.s}::time,${b.e}::time,${b.kind}::text,${id(b.weeks)}::int,${b.action === "remove"}::boolean)`.execute(
        db,
      );
    } else return json({ error: "Invalid operation" }, { status: 400 });
    return json({ ok: true });
  } catch (e) {
    return failure(e);
  }
}
