import { Kysely, PostgresDialect } from 'kysely'
import { Pool } from 'pg'

interface Database {
  patient: {
    patient_id: number
    full_name: string
  }
  appointment: never
}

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
})
