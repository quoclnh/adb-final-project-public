import {
  createHash,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";
import type { PoolClient } from "pg";
export const digest = (s: string | Buffer) =>
  createHash("sha256").update(s).digest("hex");
export function hash(pass: string, salt = randomBytes(16).toString("hex")) {
  return salt + ":" + scryptSync(pass, salt, 32).toString("hex");
}
export function equal(a: string, b: string) {
  return timingSafeEqual(Buffer.from(digest(a)), Buffer.from(digest(b)));
}
export const token = (req: Request) =>
  digest(
    req.headers.get("cookie")?.match(/(?:^|; *)cw=([a-f0-9]+)/)?.[1] || "",
  );
export async function identity(db: PoolClient, req: Request) {
  const u = (
    await db.query(
      `select user_id,username,patient_id,doctor_id,case when manager then 'manager' else user_role end role from app_user join portal_session on uid=user_id where token=$1 and expires>now() and is_active`,
      [token(req)],
    )
  ).rows[0];
  if (u)
    await db.query("select set_config('app.user_id',$1,true)", [
      String(u.user_id),
    ]);
  return u;
}
