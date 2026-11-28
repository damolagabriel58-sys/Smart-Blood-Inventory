-- 002_inventory_rpcs.sql
-- Atomic transactional RPCs for inventory operations and reporting

BEGIN;

-- 1. Atomic receipt batch + unit registration
CREATE OR REPLACE FUNCTION receive_batch(
    p_replenishment_ref TEXT,
    p_blood_group TEXT,
    p_blood_component TEXT,
    p_supply_source TEXT,
    p_received_at DATE,
    p_storage_location TEXT,
    p_units JSONB,
    p_actor TEXT DEFAULT 'dashboard_operator'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
    v_category_id INTEGER;
    v_unit_count INTEGER;
    v_item JSONB;
BEGIN
    SELECT id INTO v_category_id
    FROM blood_categories
    WHERE blood_group = p_blood_group AND blood_component = p_blood_component;

    IF v_category_id IS NULL THEN
        RAISE EXCEPTION 'Invalid blood group/component: % / %', p_blood_group, p_blood_component
            USING ERRCODE = '22023';
    END IF;

    v_unit_count := COALESCE(jsonb_array_length(p_units), 0);
    IF v_unit_count <= 0 THEN
        RAISE EXCEPTION 'Receipt batch must contain at least one unit'
            USING ERRCODE = '22023';
    END IF;

    INSERT INTO receipt_batches (replenishment_ref, category_id, received_at, supply_source, quantity)
    VALUES (p_replenishment_ref, v_category_id, p_received_at, p_supply_source, v_unit_count);

    FOR v_item IN SELECT * FROM jsonb_array_elements(p_units)
    LOOP
        INSERT INTO blood_units (
            unit_id,
            replenishment_ref,
            category_id,
            collection_at,
            expiry_at,
            storage_location,
            receipt_at,
            status
        ) VALUES (
            v_item->>'unit_id',
            p_replenishment_ref,
            v_category_id,
            (v_item->>'collection_date')::DATE,
            (v_item->>'expiry_date')::DATE,
            COALESCE(NULLIF(p_storage_location, ''), 'Main-Bank'),
            p_received_at,
            'available'
        );
    END LOOP;

    INSERT INTO audit_events (actor, action, entity_type, entity_id, details)
    VALUES (
        p_actor,
        'RECEIVE_BATCH',
        'receipt_batches',
        p_replenishment_ref,
        jsonb_build_object('category_id', v_category_id, 'quantity', v_unit_count, 'source', p_supply_source)
    );

    RETURN jsonb_build_object(
        'replenishment_ref', p_replenishment_ref,
        'units_registered', v_unit_count,
        'status', 'committed'
    );
END;
$$;

-- 2. Atomic unit issue with row lock, expiry check, and mutual exclusivity
CREATE OR REPLACE FUNCTION issue_unit(
    p_unit_id TEXT,
    p_issued_at DATE DEFAULT CURRENT_DATE,
    p_request_id BIGINT DEFAULT NULL,
    p_actor TEXT DEFAULT 'dashboard_operator'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
    v_unit RECORD;
BEGIN
    SELECT unit_id, status, expiry_at
    INTO v_unit
    FROM blood_units
    WHERE unit_id = p_unit_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Unit not found: %', p_unit_id
            USING ERRCODE = 'P0002';
    END IF;

    IF v_unit.status <> 'available' THEN
        RAISE EXCEPTION 'Unit % cannot be issued (current status: %)', p_unit_id, v_unit.status
            USING ERRCODE = 'P0001';
    END IF;

    IF v_unit.expiry_at <= p_issued_at THEN
        RAISE EXCEPTION 'Unit % is expired as of % (expiry: %)', p_unit_id, p_issued_at, v_unit.expiry_at
            USING ERRCODE = 'P0001';
    END IF;

    IF EXISTS (SELECT 1 FROM disposal_events WHERE unit_id = p_unit_id) THEN
        RAISE EXCEPTION 'Unit % already has a disposal record', p_unit_id
            USING ERRCODE = 'P0001';
    END IF;

    INSERT INTO issue_events (unit_id, request_id, issued_at)
    VALUES (p_unit_id, p_request_id, p_issued_at);

    UPDATE blood_units
    SET status = 'issued'
    WHERE unit_id = p_unit_id;

    INSERT INTO audit_events (actor, action, entity_type, entity_id, details)
    VALUES (
        p_actor,
        'ISSUE_UNIT',
        'blood_units',
        p_unit_id,
        jsonb_build_object('issued_at', p_issued_at)
    );

    RETURN jsonb_build_object('unit_id', p_unit_id, 'status', 'issued', 'issued_at', p_issued_at);
END;
$$;

-- 3. Atomic unit disposal with row lock and mutual exclusivity
CREATE OR REPLACE FUNCTION dispose_unit(
    p_unit_id TEXT,
    p_reason TEXT,
    p_disposed_at DATE DEFAULT CURRENT_DATE,
    p_actor TEXT DEFAULT 'dashboard_operator'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
    v_unit RECORD;
    v_new_status TEXT;
BEGIN
    SELECT unit_id, status
    INTO v_unit
    FROM blood_units
    WHERE unit_id = p_unit_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Unit not found: %', p_unit_id
            USING ERRCODE = 'P0002';
    END IF;

    IF v_unit.status <> 'available' THEN
        RAISE EXCEPTION 'Unit % cannot be disposed (current status: %)', p_unit_id, v_unit.status
            USING ERRCODE = 'P0001';
    END IF;

    IF EXISTS (SELECT 1 FROM issue_events WHERE unit_id = p_unit_id) THEN
        RAISE EXCEPTION 'Unit % has already been issued', p_unit_id
            USING ERRCODE = 'P0001';
    END IF;

    v_new_status := CASE WHEN p_reason = 'Expired' THEN 'expired' ELSE 'discarded' END;

    INSERT INTO disposal_events (unit_id, disposed_at, reason)
    VALUES (p_unit_id, p_disposed_at, p_reason);

    UPDATE blood_units
    SET status = v_new_status
    WHERE unit_id = p_unit_id;

    INSERT INTO audit_events (actor, action, entity_type, entity_id, details)
    VALUES (
        p_actor,
        'DISPOSE_UNIT',
        'blood_units',
        p_unit_id,
        jsonb_build_object('disposed_at', p_disposed_at, 'reason', p_reason, 'new_status', v_new_status)
    );

    RETURN jsonb_build_object('unit_id', p_unit_id, 'status', v_new_status, 'disposed_at', p_disposed_at);
END;
$$;

-- 4. Wastage aggregation report
CREATE OR REPLACE FUNCTION get_wastage_report(
    p_start_date DATE DEFAULT '2024-01-01',
    p_end_date DATE DEFAULT CURRENT_DATE,
    p_blood_component TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE sql
STABLE
AS $$
WITH filtered_disposals AS (
    SELECT
        de.disposed_at,
        de.reason,
        bc.blood_component,
        bc.blood_group
    FROM disposal_events de
    JOIN blood_units bu ON bu.unit_id = de.unit_id
    JOIN blood_categories bc ON bc.id = bu.category_id
    WHERE de.disposed_at BETWEEN p_start_date AND p_end_date
      AND (p_blood_component IS NULL OR bc.blood_component = p_blood_component)
),
filtered_receipts AS (
    SELECT COUNT(*)::INTEGER AS total_received
    FROM blood_units bu
    JOIN blood_categories bc ON bc.id = bu.category_id
    WHERE bu.receipt_at BETWEEN p_start_date AND p_end_date
      AND (p_blood_component IS NULL OR bc.blood_component = p_blood_component)
)
SELECT jsonb_build_object(
    'total_waste', (SELECT COUNT(*) FROM filtered_disposals),
    'total_received', (SELECT total_received FROM filtered_receipts),
    'waste_rate_pct', CASE
        WHEN (SELECT total_received FROM filtered_receipts) = 0 THEN 0
        ELSE ROUND(((SELECT COUNT(*) FROM filtered_disposals)::NUMERIC / (SELECT total_received FROM filtered_receipts)) * 100, 2)
    END,
    'by_reason', COALESCE((
        SELECT jsonb_agg(jsonb_build_object('reason', reason, 'count', cnt) ORDER BY cnt DESC)
        FROM (SELECT reason, COUNT(*)::INTEGER AS cnt FROM filtered_disposals GROUP BY reason) r
    ), '[]'::jsonb),
    'by_component', COALESCE((
        SELECT jsonb_agg(jsonb_build_object('blood_component', blood_component, 'count', cnt) ORDER BY cnt DESC)
        FROM (SELECT blood_component, COUNT(*)::INTEGER AS cnt FROM filtered_disposals GROUP BY blood_component) c
    ), '[]'::jsonb),
    'monthly_trend', COALESCE((
        SELECT jsonb_agg(jsonb_build_object('month', TO_CHAR(month_dt, 'YYYY-MM'), 'count', cnt) ORDER BY month_dt)
        FROM (
            SELECT DATE_TRUNC('month', disposed_at)::DATE AS month_dt, COUNT(*)::INTEGER AS cnt
            FROM filtered_disposals
            GROUP BY DATE_TRUNC('month', disposed_at)::DATE
        ) m
    ), '[]'::jsonb)
);
$$;

COMMIT;
