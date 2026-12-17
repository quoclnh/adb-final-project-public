// Local "query playground" for spatial.sql: pick a query, type parameters, see rows + map.
// Only the named queries in spatial.sql can be run (no free-form SQL). Listens on 127.0.0.1 only.
//
//   npm i pg
//   $env:DATABASE_URL = "postgres://postgres:PASSWORD@localhost:5432/healthcare"
//   node playground.mjs          ->  open http://localhost:5055
import http from 'node:http';
import fs from 'node:fs';
import pg from 'pg';

const { Pool, types } = pg;
// keep date / timestamp / timestamptz / interval as plain strings (no timezone shifting)
for (const oid of [1082, 1114, 1184, 1186]) types.setTypeParser(oid, v => v);

const read = f => fs.readFileSync(new URL(f, import.meta.url), 'utf8');
const sql = read('./spatial.sql');
const tests = JSON.parse(read('./spatial.tests.json'));
const html = read('./playground.html');

// ---- parse spatial.sql into { name, description, params, text } ----
const queries = {};
for (const block of sql.split(/^-- name:\s*/m).slice(1)) {
  const lines = block.split('\n');
  const name = lines.shift().trim();
  const header = [];
  while (lines.length && lines[0].startsWith('--')) header.push(lines.shift());
  const text = lines.join('\n').trim();
  const params = [...header.join('\n').matchAll(/\$(\d+)\s+(\w+)\s+(int|float8|text|timestamp|date)\b/g)]
    .map(m => ({ n: +m[1], label: m[2], type: m[3] }))
    .sort((a, b) => a.n - b.n);
  const defaults = tests[name]?.params ?? [];
  params.forEach((p, i) => (p.default = defaults[i] ?? ''));
  const description = header
    .filter(l => !/^-- params:/.test(l) && !/^--\s+\$\d/.test(l))
    .map(l => l.replace(/^--\s?/, ''))
    .join(' ')
    .trim();
  queries[name] = { name, description, params, text };
}

if (!process.env.DATABASE_URL) {
  console.error('Set DATABASE_URL first, e.g.  $env:DATABASE_URL = "postgres://postgres:PASSWORD@localhost:5432/healthcare"');
  process.exit(1);
}
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 4 });

const send = (res, code, body, type = 'application/json') => {
  res.writeHead(code, { 'Content-Type': `${type}; charset=utf-8` });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
};

const PORT = Number(process.env.PORT || 5055);
http.createServer(async (req, res) => {
  try {
    if (req.method === 'GET' && req.url === '/') return send(res, 200, html, 'text/html');
    if (req.method === 'GET' && req.url === '/api/queries') {
      return send(res, 200, Object.values(queries).map(({ text, ...q }) => q));
    }
    if (req.method === 'POST' && req.url === '/api/run') {
      let raw = '';
      for await (const chunk of req) raw += chunk;
      const { name, params = [] } = JSON.parse(raw);
      const q = queries[name];
      if (!q) return send(res, 404, { error: 'unknown query' });
      // empty input -> NULL; everything else is sent as text and cast by the $n::type in the SQL
      const values = q.params.map((p, i) => (params[i] === '' || params[i] == null ? null : String(params[i])));
      const client = await pool.connect();
      try {
        await client.query("SET statement_timeout = '15s'");
        const t0 = Date.now();
        const r = await client.query(q.text, values);
        return send(res, 200, { fields: r.fields.map(f => f.name), rows: r.rows, rowCount: r.rowCount, ms: Date.now() - t0 });
      } catch (e) {
        return send(res, 200, { error: e.message });
      } finally {
        client.release();
      }
    }
    send(res, 404, { error: 'not found' });
  } catch (e) {
    send(res, 500, { error: e.message });
  }
}).listen(PORT, '127.0.0.1', () => console.log(`Playground ready: http://localhost:${PORT}  (${Object.keys(queries).length} queries)`));
