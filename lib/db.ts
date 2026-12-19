import { Kysely, PostgresDialect } from 'kysely'
import { Pool, types } from 'pg'
import { publishQueryLog } from './query-monitor'

interface Database {
  patient: {
    patient_id: number
    full_name: string
  }
  appointment: never
}

// TIMESTAMP WITHOUT TIME ZONE columns hold Taipei wall-clock time. pg would
// turn them into a Date in the server's time zone (UTC on Netlify), and JSON
// then sends "09:00Z", which a browser in Taipei reads as 17:00. Keep the text.
types.setTypeParser(types.builtins.TIMESTAMP, (value: string) => value.replace(' ', 'T'))

export const pool = new Pool(
  process.env.DATABASE_URL
    ? { connectionString: process.env.DATABASE_URL }
    : {
        host: process.env.PGHOST || '127.0.0.1',
        port: Number(process.env.PGPORT || 5434),
        database: process.env.PGDATABASE || 'healthcare_db',
        user: process.env.PGUSER || 'postgres',
        password: process.env.PGPASSWORD,
      },
)

export const db = new Kysely<Database>({
  dialect: new PostgresDialect({ pool }),
  log(event) {
    publishQueryLog({
      level: event.level,
      sql: event.query.sql,
      parameters: event.query.parameters,
      durationMs: event.queryDurationMillis,
      ...(event.level === 'error' ? { error: event.error } : {}),
    })
  },
})
