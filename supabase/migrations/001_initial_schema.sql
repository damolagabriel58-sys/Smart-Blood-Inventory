-- 001_initial_schema.sql
-- Smart Blood Bank Inventory Management System
-- PostgreSQL / Supabase operational schema

BEGIN;

CREATE TABLE IF NOT EXISTS blood_categories (
    id SERIAL PRIMARY KEY,
    blood_group TEXT NOT NULL CHECK (blood_group IN ('O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-')),
    blood_component TEXT NOT NULL CHECK (blood_component IN ('Whole blood', 'Red blood cells', 'Platelets', 'Plasma')),
    UNIQUE (blood_group, blood_component)
);

CREATE TABLE IF NOT EXISTS receipt_batches (
    replenishment_ref TEXT PRIMARY KEY,
    category_id INTEGER NOT NULL REFERENCES blood_categories(id),
    received_at DATE NOT NULL,
    supply_source TEXT NOT NULL CHECK (supply_source IN ('Donation', 'Internal collection', 'Transfer', 'External supply')),
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS blood_units (
    unit_id TEXT PRIMARY KEY,
    replenishment_ref TEXT NOT NULL REFERENCES receipt_batches(replenishment_ref),
    category_id INTEGER NOT NULL REFERENCES blood_categories(id),
    collection_at DATE NOT NULL,
    expiry_at DATE NOT NULL,
    storage_location TEXT NOT NULL DEFAULT 'Main-Bank',
    receipt_at DATE NOT NULL,
    status TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'issued', 'expired', 'discarded')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (expiry_at >= collection_at)
);

CREATE INDEX IF NOT EXISTS idx_blood_units_cat_status ON blood_units (category_id, status);
CREATE INDEX IF NOT EXISTS idx_blood_units_expiry_status ON blood_units (expiry_at, status);
CREATE INDEX IF NOT EXISTS idx_blood_units_receipt_at ON blood_units (receipt_at);

CREATE TABLE IF NOT EXISTS daily_requests (
    id BIGSERIAL PRIMARY KEY,
    category_id INTEGER NOT NULL REFERENCES blood_categories(id),
    request_date DATE NOT NULL,
    units_requested INTEGER NOT NULL CHECK (units_requested >= 0),
    units_issued INTEGER NOT NULL DEFAULT 0 CHECK (units_issued >= 0),
    units_unfulfilled INTEGER NOT NULL DEFAULT 0 CHECK (units_unfulfilled >= 0),
    shortage_flag SMALLINT NOT NULL DEFAULT 0 CHECK (shortage_flag IN (0, 1)),
    UNIQUE (category_id, request_date)
);

CREATE INDEX IF NOT EXISTS idx_daily_requests_date ON daily_requests (request_date, category_id);

CREATE TABLE IF NOT EXISTS issue_events (
    id BIGSERIAL PRIMARY KEY,
    unit_id TEXT NOT NULL UNIQUE REFERENCES blood_units(unit_id),
    request_id BIGINT REFERENCES daily_requests(id),
    issued_at DATE NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_issue_events_date ON issue_events (issued_at);

CREATE TABLE IF NOT EXISTS disposal_events (
    id BIGSERIAL PRIMARY KEY,
    unit_id TEXT NOT NULL UNIQUE REFERENCES blood_units(unit_id),
    disposed_at DATE NOT NULL,
    reason TEXT NOT NULL CHECK (reason IN (
        'Expired',
        'Damage',
        'Storage issue',
        'Temperature excursion',
        'Other documented reason'
    )),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_disposal_events_date ON disposal_events (disposed_at);

CREATE TABLE IF NOT EXISTS stock_policies (
    category_id INTEGER PRIMARY KEY REFERENCES blood_categories(id),
    minimum_stock INTEGER NOT NULL DEFAULT 10 CHECK (minimum_stock >= 0),
    safety_stock INTEGER NOT NULL DEFAULT 8 CHECK (safety_stock >= 0),
    near_expiry_days INTEGER NOT NULL DEFAULT 7 CHECK (near_expiry_days >= 1),
    lead_time_days INTEGER NOT NULL DEFAULT 1 CHECK (lead_time_days >= 0),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS forecast_runs (
    run_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    origin_date DATE NOT NULL,
    model_version TEXT NOT NULL,
    data_source TEXT NOT NULL DEFAULT 'synthetic_demo',
    generated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS forecast_values (
    id BIGSERIAL PRIMARY KEY,
    run_id UUID NOT NULL REFERENCES forecast_runs(run_id) ON DELETE CASCADE,
    category_id INTEGER NOT NULL REFERENCES blood_categories(id),
    target_date DATE NOT NULL,
    horizon INTEGER NOT NULL CHECK (horizon BETWEEN 1 AND 7),
    predicted_units NUMERIC(10, 2) NOT NULL CHECK (predicted_units >= 0),
    UNIQUE (run_id, category_id, target_date)
);

CREATE INDEX IF NOT EXISTS idx_forecast_values_lookup ON forecast_values (category_id, target_date);

CREATE TABLE IF NOT EXISTS audit_events (
    id BIGSERIAL PRIMARY KEY,
    actor TEXT NOT NULL DEFAULT 'dashboard_operator',
    action TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    details JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Seed the 32 canonical ABO/Rh x Component categories
INSERT INTO blood_categories (blood_group, blood_component)
SELECT g.blood_group, c.blood_component
FROM (VALUES ('O+'), ('O-'), ('A+'), ('A-'), ('B+'), ('B-'), ('AB+'), ('AB-')) AS g(blood_group)
CROSS JOIN (VALUES ('Whole blood'), ('Red blood cells'), ('Platelets'), ('Plasma')) AS c(blood_component)
ON CONFLICT (blood_group, blood_component) DO NOTHING;

-- Seed default stock policies for every category
INSERT INTO stock_policies (category_id, minimum_stock, safety_stock, near_expiry_days, lead_time_days)
SELECT id, 10, 8, 7, 1 FROM blood_categories
ON CONFLICT (category_id) DO NOTHING;

-- Current stock summary view (reconciles eligible stock against policy thresholds)
CREATE OR REPLACE VIEW v_current_stock_summary AS
SELECT
    bc.id AS category_id,
    bc.blood_group,
    bc.blood_component,
    COUNT(bu.unit_id) FILTER (
        WHERE bu.status = 'available' AND bu.expiry_at > CURRENT_DATE
    )::INTEGER AS available_units,
    COUNT(bu.unit_id) FILTER (
        WHERE bu.status = 'available'
          AND bu.expiry_at > CURRENT_DATE
          AND bu.expiry_at <= CURRENT_DATE + sp.near_expiry_days
    )::INTEGER AS near_expiry_7d,
    COUNT(bu.unit_id) FILTER (
        WHERE bu.status = 'available' AND bu.expiry_at <= CURRENT_DATE
    )::INTEGER AS expired_in_stock,
    sp.minimum_stock AS minimum_threshold,
    sp.safety_stock,
    sp.near_expiry_days,
    sp.lead_time_days,
    (
        COUNT(bu.unit_id) FILTER (
            WHERE bu.status = 'available' AND bu.expiry_at > CURRENT_DATE
        ) < sp.minimum_stock
    ) AS is_low_stock
FROM blood_categories bc
JOIN stock_policies sp ON sp.category_id = bc.id
LEFT JOIN blood_units bu ON bu.category_id = bc.id
GROUP BY bc.id, bc.blood_group, bc.blood_component, sp.minimum_stock, sp.safety_stock, sp.near_expiry_days, sp.lead_time_days
ORDER BY bc.id;

-- Derived daily inventory ledger view for reporting and ML feature extraction
CREATE OR REPLACE VIEW v_daily_inventory_ledger AS
WITH daily_rec AS (
    SELECT category_id, receipt_at AS ledger_date, COUNT(*)::INTEGER AS units_received
    FROM blood_units
    GROUP BY category_id, receipt_at
),
daily_iss AS (
    SELECT bu.category_id, ie.issued_at AS ledger_date, COUNT(*)::INTEGER AS units_issued
    FROM issue_events ie
    JOIN blood_units bu ON bu.unit_id = ie.unit_id
    GROUP BY bu.category_id, ie.issued_at
),
daily_disp AS (
    SELECT
        bu.category_id,
        de.disposed_at AS ledger_date,
        COUNT(*) FILTER (WHERE de.reason = 'Expired')::INTEGER AS units_expired,
        COUNT(*) FILTER (WHERE de.reason <> 'Expired')::INTEGER AS units_other_discarded,
        COUNT(*)::INTEGER AS units_wasted
    FROM disposal_events de
    JOIN blood_units bu ON bu.unit_id = de.unit_id
    GROUP BY bu.category_id, de.disposed_at
)
SELECT
    dr.request_date AS ledger_date,
    bc.id AS category_id,
    bc.blood_group,
    bc.blood_component,
    COALESCE(rec.units_received, 0) AS units_received,
    dr.units_requested,
    COALESCE(iss.units_issued, dr.units_issued) AS units_issued,
    dr.units_unfulfilled,
    dr.shortage_flag,
    COALESCE(disp.units_expired, 0) AS units_expired,
    COALESCE(disp.units_other_discarded, 0) AS units_other_discarded,
    COALESCE(disp.units_wasted, 0) AS units_wasted
FROM daily_requests dr
JOIN blood_categories bc ON bc.id = dr.category_id
LEFT JOIN daily_rec rec ON rec.category_id = dr.category_id AND rec.ledger_date = dr.request_date
LEFT JOIN daily_iss iss ON iss.category_id = dr.category_id AND iss.ledger_date = dr.request_date
LEFT JOIN daily_disp disp ON disp.category_id = dr.category_id AND disp.ledger_date = dr.request_date;

COMMIT;
