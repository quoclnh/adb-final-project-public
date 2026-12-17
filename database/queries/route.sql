-- Exact minimum estimated time from car (0) via all pickups to clinic ($2).
-- For small groups, enumerate valid orders, tie-breaking by distance.
WITH RECURSIVE edges AS MATERIALIZED (
 SELECT * FROM jsonb_to_recordset($1::jsonb) AS e(src int,dst int,seconds int,metres int)
 WHERE seconds IS NOT NULL AND dst>0
), tour(at_node,visited,elapsed,dist) AS (
 SELECT 0,array[0],0::bigint,0::bigint
 UNION ALL
 SELECT e.dst,t.visited||e.dst,t.elapsed+e.seconds,t.dist+e.metres
 FROM tour t JOIN edges e ON e.src=t.at_node
 WHERE NOT e.dst=ANY(t.visited) AND (e.dst=$2::int)=(cardinality(t.visited)=$2::int)
)
SELECT visited FROM tour WHERE at_node=$2::int ORDER BY elapsed,dist,visited LIMIT 1;
