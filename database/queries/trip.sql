-- Fixed endpoints, traffic evaluated at the chosen departure time.
-- Input order: car, pickups, clinic. A closed crossing forbids that leg.
WITH pts AS (
 SELECT ordinality::int-1 i,ST_SetSRID(ST_MakePoint((p->>'lon')::float8,(p->>'lat')::float8),4326) pt
 FROM jsonb_array_elements($1::jsonb) WITH ORDINALITY v(p,ordinality)
), edges AS (
 SELECT a.i src,b.i dst,ST_MakeLine(a.pt,b.pt) seg,ST_Distance(a.pt::geography,b.pt::geography) metres
 FROM pts a CROSS JOIN pts b WHERE a.i<>b.i
)
SELECT src,dst,round(metres)::int metres,ST_AsText(seg) path,
 CASE WHEN bool_or(t.condition_id is not null and (t.travel_time is null or t.condition_type='roadblock')) THEN null
 ELSE round(metres/($3::float8/3.6)+coalesce(sum(extract(epoch from t.travel_time)),0))::int END seconds,
 count(t.condition_id)::int incidents
FROM edges e LEFT JOIN traffic_condition t ON ST_Intersects(e.seg,t.road_section)
AND t.start_time<=$2::timestamp AND (t.end_time IS NULL OR t.end_time>$2::timestamp)
GROUP BY src,dst,metres,seg;
