import { classroomCode } from "./demo-code.mjs";
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { age } from "@electric-sql/pglite-age";
import { postgis } from "@electric-sql/pglite-postgis";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { existsSync, writeFileSync, readFileSync as readKey } from "node:fs";
import { spawn } from "node:child_process";

const read = (file) => readFileSync("database/" + file, "utf8");
const db = await PGlite.create(
  resolve(process.env.CAREWAY_DIR || ".careway-db"),
  { extensions: { postgis, btree_gist, age } },
);
try {
  await db.exec("SET search_path = public, ag_catalog");
  if (
    !(await db.query("select to_regclass('portal_session') as installed"))
      .rows[0].installed
  ) {
    for (const file of [
      "schema/Schema.sql",
      "migrations/001-add-clinic-name.sql",
      "migrations/002-add-area-name.sql",
      "migrations/003-add-appointment-status.sql",
      "imports/seeds/all_inserts-Updated 07.12.26.sql",
      "queries/workspace.sql",
      "queries/local-sequence.sql",
      "schema/graph_sql/graph-setup.sql",
      "schema/graph_sql/graph-population.sql",
      "queries/portal.sql",
    ]) {
      console.log("Loading", file);
      await db.exec(read(file).replaceAll("LOAD 'age';", ""));
    }
  }
  if (!existsSync(".careway-key"))
    writeFileSync(".careway-key", randomBytes(10).toString("hex"), {
      mode: 0o600,
    });
  const pass = readKey(".careway-key", "utf8").trim();
  console.log("Classroom sign-in • use these only with the teaching dataset");
  for (const name of ["patient1", "doctor48", "care.dispatch", "care.manager"])
    console.log(name, classroomCode(pass, name));
  await db.exec("SET search_path = public, ag_catalog");
  await db.query("select '1'::ag_catalog.agtype");
  console.log(
    (
      await db.query(
        "SELECT count(*) FROM cypher('healthcare_graph', $$ MATCH (d:Doctor) RETURN d $$) as (d agtype)",
      )
    ).rows,
  );
  const server = new PGLiteSocketServer({
    db,
    port: 55439,
    host: "127.0.0.1",
    maxConnections: 1,
  });
  await server.start();
  console.log("Local dataset ready");
  if (!process.argv.includes("--db-only")) {
    const child = spawn(
      process.execPath,
      ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1"],
      {
        stdio: "inherit",
        env: {
          ...process.env,
          DATABASE_URL: "postgres://postgres@127.0.0.1:55439/postgres",
          CAREWAY_LOCAL: "1",
          CAREWAY_SAMPLE: pass,
          CAREWAY_GRAPH: "1",
        },
      },
    );
    const stop = () => { if (!child.killed) child.kill("SIGTERM") }
    process.once("SIGINT",stop)
    process.once("SIGTERM",stop)
    child.on("exit", async (code) => {
      await server.stop()
      await db.close()
      process.exit(code ?? 0)
    });
  }
} catch (error) {
  console.error(error.message, error.detail, error.where);
  process.exit(1);
}
