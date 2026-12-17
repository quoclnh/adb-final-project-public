import 'server-only'
import { Pool } from 'pg'

const globalForDatabase = globalThis as typeof globalThis & {
  databasePool?: Pool
}

export function getDatabasePool() {
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is not configured')
  }

  globalForDatabase.databasePool ??= new Pool({
    connectionString: process.env.DATABASE_URL,
  })

  return globalForDatabase.databasePool
}
