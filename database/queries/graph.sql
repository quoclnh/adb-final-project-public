-- Candidate discovery adapted from graph-queries.sql. The handler substitutes only
-- validated integer identifiers. Availability is always checked in PostgreSQL.
SELECT DISTINCT candidate_id::text::int AS doctor_id
FROM cypher('healthcare_graph', $$
 MATCH (d:Doctor {doctor_id: SOURCE_DOCTOR})-[:PRACTICES_IN]->(area:Area)<-[:PRACTICES_IN]-(other:Doctor)
 WHERE other.doctor_id <> d.doctor_id
 RETURN DISTINCT other.doctor_id
$$) AS candidates(candidate_id agtype);
