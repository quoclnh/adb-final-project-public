import { createHmac } from "node:crypto";
export const classroomCode = (key, account) =>
  createHmac("sha256", key).update(account).digest("hex").slice(0, 16);
