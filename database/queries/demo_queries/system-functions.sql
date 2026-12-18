CREATE OR REPLACE FUNCTION get_user_functions()
RETURNS TABLE (
    schema_name name,
    function_name name,
    arguments text,
    return_type text
)
LANGUAGE sql
STABLE
AS $$
SELECT
    n.nspname AS schema_name,
    p.proname AS function_name,
    pg_get_function_arguments(p.oid) AS arguments,
    pg_get_function_result(p.oid) AS return_type
FROM pg_proc p
         JOIN pg_namespace n ON p.pronamespace = n.oid
WHERE n.nspname NOT IN ('pg_catalog', 'information_schema', 'demo')
  AND p.prokind = 'f'
  AND NOT EXISTS (
    SELECT 1
    FROM pg_depend d
    WHERE d.objid = p.oid
      AND d.deptype = 'e'
)
ORDER BY schema_name, function_name;
$$;
