-- 003_rls_and_grants.sql
-- Grant anonymous read access for the dashboard and RPC execute rights.
-- The frontend uses the anon (publishable) key — no authenticated user.
-- Write operations (receive_batch, issue_unit, dispose_unit) are protected
-- by SECURITY DEFINER on the function; we only expose EXECUTE to anon
-- here because the functions themselves enforce all business rules.

BEGIN;

-- ─── Enable Row Level Security on every operational table ──────────────────

ALTER TABLE blood_categories     ENABLE ROW LEVEL SECURITY;
ALTER TABLE blood_units          ENABLE ROW LEVEL SECURITY;
ALTER TABLE receipt_batches      ENABLE ROW LEVEL SECURITY;
ALTER TABLE daily_requests       ENABLE ROW LEVEL SECURITY;
ALTER TABLE issue_events         ENABLE ROW LEVEL SECURITY;
ALTER TABLE disposal_events      ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_policies       ENABLE ROW LEVEL SECURITY;
ALTER TABLE forecast_runs        ENABLE ROW LEVEL SECURITY;
ALTER TABLE forecast_values      ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_events         ENABLE ROW LEVEL SECURITY;

-- ─── Table-level SELECT grants + Read-only RLS policies for anon ───────────
-- PostgreSQL requires both table-level GRANT SELECT and an RLS policy
-- for the anon role to read tables (or call SECURITY INVOKER RPCs).
-- No INSERT/UPDATE/DELETE privilege is granted — the anon role cannot mutate
-- rows directly; all writes must go through the SECURITY DEFINER RPCs.

GRANT SELECT ON blood_categories, blood_units, receipt_batches, daily_requests,
    issue_events, disposal_events, stock_policies, forecast_runs,
    forecast_values, audit_events TO anon;

DROP POLICY IF EXISTS "anon can read blood_categories" ON blood_categories;
CREATE POLICY "anon can read blood_categories"
    ON blood_categories FOR SELECT TO anon USING (true);

DROP POLICY IF EXISTS "anon can read blood_units" ON blood_units;
CREATE POLICY "anon can read blood_units"
    ON blood_units FOR SELECT TO anon USING (true);

DROP POLICY IF EXISTS "anon can read receipt_batches" ON receipt_batches;
CREATE POLICY "anon can read receipt_batches"
    ON receipt_batches FOR SELECT TO anon USING (true);

DROP POLICY IF EXISTS "anon can read daily_requests" ON daily_requests;
CREATE POLICY "anon can read daily_requests"
    ON daily_requests FOR SELECT TO anon USING (true);

DROP POLICY IF EXISTS "anon can read issue_events" ON issue_events;
CREATE POLICY "anon can read issue_events"
    ON issue_events FOR SELECT TO anon USING (true);

DROP POLICY IF EXISTS "anon can read disposal_events" ON disposal_events;
CREATE POLICY "anon can read disposal_events"
    ON disposal_events FOR SELECT TO anon USING (true);

DROP POLICY IF EXISTS "anon can read stock_policies" ON stock_policies;
CREATE POLICY "anon can read stock_policies"
    ON stock_policies FOR SELECT TO anon USING (true);

DROP POLICY IF EXISTS "anon can read forecast_runs" ON forecast_runs;
CREATE POLICY "anon can read forecast_runs"
    ON forecast_runs FOR SELECT TO anon USING (true);

DROP POLICY IF EXISTS "anon can read forecast_values" ON forecast_values;
CREATE POLICY "anon can read forecast_values"
    ON forecast_values FOR SELECT TO anon USING (true);

DROP POLICY IF EXISTS "anon can read audit_events" ON audit_events;
CREATE POLICY "anon can read audit_events"
    ON audit_events FOR SELECT TO anon USING (true);

-- ─── Grant EXECUTE on RPCs to the anon role ────────────────────────────────
-- The functions are SECURITY DEFINER (run as the postgres owner),
-- so granting EXECUTE is safe — the anon user cannot escalate privileges.

GRANT EXECUTE ON FUNCTION get_wastage_report(DATE, DATE, TEXT) TO anon;
GRANT EXECUTE ON FUNCTION receive_batch(TEXT, TEXT, TEXT, TEXT, DATE, TEXT, JSONB, TEXT) TO anon;
GRANT EXECUTE ON FUNCTION issue_unit(TEXT, DATE, BIGINT, TEXT) TO anon;
GRANT EXECUTE ON FUNCTION dispose_unit(TEXT, TEXT, DATE, TEXT) TO anon;

-- ─── Grant SELECT on the two views to the anon role ────────────────────────
-- Views are not tables — RLS on the underlying tables already applies,
-- but we also need an explicit GRANT on the view objects themselves.

GRANT SELECT ON v_current_stock_summary TO anon;
GRANT SELECT ON v_daily_inventory_ledger TO anon;

COMMIT;
