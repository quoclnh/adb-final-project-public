import { Pool, types, type PoolClient } from "pg";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// Preserve the team's local wall-clock timestamps and calendar dates.
types.setTypeParser(1114, (value) => value);
types.setTypeParser(1082, (value) => value);
types.setTypeParser(1186, (value) => value);
const globalDb = globalThis as typeof globalThis & { carePool?: Pool };
export async function transaction<T>(action: (db: PoolClient) => Promise<T>) {
  if (!process.env.DATABASE_URL)
    throw new Error("Missing database configuration");
  const pool = (globalDb.carePool ??= new Pool({
    connectionString: process.env.DATABASE_URL,
    max: process.env.CAREWAY_LOCAL === "1" ? 1 : 6,
    connectionTimeoutMillis: 15000,
  }));
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    await db.query("SET LOCAL TIME ZONE 'Asia/Taipei'");
    await db.query("SET LOCAL search_path = public, ag_catalog");
    const result = await action(db);
    await db.query("COMMIT");
    return result;
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  } finally {
    db.release();
  }
}
export function sql(file: string) {
  return readFileSync(
    join(process.cwd(), "database", "queries", file + ".sql"),
    "utf8",
  );
}
export function spatial(name: string) {
  const part = sql("spatial")
    .split(/^-- name: /m)
    .find(
      (block) => block.startsWith(name + "\n") || block.startsWith(name + "\r"),
    );
  if (!part) throw new Error("Missing spatial query");
  return part.slice(part.indexOf("\n") + 1);
}
// PostgreSQL closes a refcursor on commit. Fetch and close it on this same client.
export async function cursor(
  db: PoolClient,
  statement: string,
  args: unknown[],
) {
  await db.query(statement, args);
  const result = await db.query("FETCH ALL FROM v_out");
  await db.query("CLOSE v_out");
  return result.rows;
}
