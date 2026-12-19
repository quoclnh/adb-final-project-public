import { NextResponse } from 'next/server'
import type { PoolClient } from 'pg'
import { pool } from '@/lib/db'

type RoutineParameter = {
  name: string
  type: string
  optional: boolean
}

type Routine = {
  id: string
  schema_name: string
  name: string
  signature: string
  volatility: 'i' | 's' | 'v'
  returns_rows: boolean
  parameters: RoutineParameter[]
}

const routineQuery = `
  WITH user_functions AS (
    SELECT schema_name, function_name, arguments
    FROM public.get_user_functions()
  )
  SELECT
    p.oid::text AS id,
    n.nspname AS schema_name,
    p.proname AS name,
    pg_catalog.pg_get_function_identity_arguments(p.oid) AS signature,
    p.provolatile AS volatility,
    (p.proretset OR p.prorettype = 'record'::regtype OR t.typtype = 'c') AS returns_rows,
    args.parameters
  FROM pg_catalog.pg_proc p
  JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
  JOIN pg_catalog.pg_type t ON t.oid = p.prorettype
  JOIN user_functions f
    ON f.schema_name = n.nspname
    AND f.function_name = p.proname
    AND f.arguments = pg_catalog.pg_get_function_arguments(p.oid)
  LEFT JOIN LATERAL (
    SELECT COALESCE(
      json_agg(
        json_build_object(
          'name', input_args.arg_name,
          'type', pg_catalog.format_type(input_args.type_oid, NULL),
          'optional', input_args.input_position > p.pronargs - p.pronargdefaults
        )
        ORDER BY input_args.input_position
      ),
      '[]'::json
    ) AS parameters
    FROM (
      SELECT
        all_args.type_oid,
        NULLIF(all_args.arg_name, '') AS arg_name,
        row_number() OVER (ORDER BY all_args.ordinality)::integer AS input_position
      FROM (
        SELECT
          declared_args.type_oid,
          declared_args.ordinality,
          p.proargnames[declared_args.ordinality] AS arg_name,
          COALESCE(p.proargmodes[declared_args.ordinality], 'i'::"char") AS mode
        FROM unnest(COALESCE(p.proallargtypes, p.proargtypes::oid[]))
          WITH ORDINALITY AS declared_args(type_oid, ordinality)
      ) all_args
      WHERE all_args.mode IN ('i', 'b', 'v')
    ) input_args
  ) args ON TRUE
  WHERE p.prokind = 'f'
    AND p.prorettype NOT IN ('trigger'::regtype, 'event_trigger'::regtype)
  ORDER BY p.proname, signature
`

async function getRoutines(client: PoolClient): Promise<Routine[]> {
  const { rows } = await client.query<Routine>(routineQuery)
  return rows
}

function isAdmin(request: Request) {
  const url = new URL(request.url)
  return url.searchParams.get('role') === 'Admin'
}

function responseRows(rows: Record<string, unknown>[]) {
  return {
    columns: rows.length ? Object.keys(rows[0]) : [],
    rows: rows.slice(0, 200),
    rowCount: rows.length,
    truncated: rows.length > 200,
  }
}

export async function GET(request: Request) {
  if (!isAdmin(request)) {
    return NextResponse.json({ error: 'Admin role required' }, { status: 403 })
  }

  try {
    const client = await pool.connect()
    try {
      return NextResponse.json({ functions: await getRoutines(client) })
    } finally {
      client.release()
    }
  } catch (error) {
    console.error('Failed to load database functions', error)
    return NextResponse.json({ error: 'Unable to load database functions' }, { status: 500 })
  }
}

export async function POST(request: Request) {
  let body: Record<string, unknown>
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  if (body.role !== 'Admin') {
    return NextResponse.json({ error: 'Admin role required' }, { status: 403 })
  }

  const client = await pool.connect().catch((error) => {
    console.error('Could not connect to database console', error)
    return null
  })
  if (!client) {
    return NextResponse.json({ error: 'Unable to connect to the database' }, { status: 503 })
  }

  let inTransaction = false
  try {
    if (body.mode === 'sql') {
      if (typeof body.query !== 'string' || !body.query.trim()) {
        return NextResponse.json({ error: 'Enter a SQL query' }, { status: 400 })
      }

      const statement = body.query.trim().replace(/;+\s*$/, '')
      if (!/^(select|with)\b/i.test(statement)) {
        return NextResponse.json(
          { error: 'Only read-only SELECT and WITH queries are allowed here' },
          { status: 400 },
        )
      }

      await client.query('BEGIN READ ONLY')
      inTransaction = true
      await client.query("SET LOCAL statement_timeout = '10s'")
      // A bound parameter makes pg use the extended protocol, which runs exactly
      // one statement, so "...; COMMIT; DROP ..." cannot escape READ ONLY
      const result = await client.query(
        `SELECT * FROM (${statement}) AS "__database_query" LIMIT $1`,
        [201],
      )
      await client.query('COMMIT')
      inTransaction = false
      return NextResponse.json(responseRows(result.rows))
    }

    if (body.mode !== 'function' || typeof body.functionId !== 'string' || !Array.isArray(body.args)) {
      return NextResponse.json({ error: 'Choose a function and provide its arguments' }, { status: 400 })
    }

    const routines = await getRoutines(client)
    const routine = routines.find((item) => item.id === body.functionId)
    if (!routine) {
      return NextResponse.json({ error: 'The selected database function is unavailable' }, { status: 400 })
    }

    const args = body.args
    const requiredCount = routine.parameters.filter((parameter) => !parameter.optional).length
    if (args.length < requiredCount || args.length > routine.parameters.length) {
      return NextResponse.json({ error: 'Provide values for all required function parameters' }, { status: 400 })
    }

    const quotedName = `"${routine.schema_name.replace(/"/g, '""')}"."${routine.name.replace(/"/g, '""')}"`
    const placeholders = args.map((_, index) =>
      `$${index + 1}::${routine.parameters[index].type}`,
    )
    const call = `${quotedName}(${placeholders.join(', ')})`
    const statement = routine.returns_rows
      ? `SELECT * FROM ${call} LIMIT 201`
      : `SELECT ${call} AS result`

    await client.query('BEGIN')
    inTransaction = true
    await client.query("SET LOCAL statement_timeout = '10s'")
    const result = await client.query(statement, args)
    await client.query('COMMIT')
    inTransaction = false
    return NextResponse.json(responseRows(result.rows))
  } catch (error) {
    if (inTransaction) {
      await client.query('ROLLBACK').catch((rollbackError) => {
        console.error('Could not roll back database console transaction', rollbackError)
      })
    }
    console.error('Database console query failed', error)
    const message = error instanceof Error ? error.message : 'Database query failed'
    return NextResponse.json({ error: message }, { status: 400 })
  } finally {
    client.release()
  }
}
