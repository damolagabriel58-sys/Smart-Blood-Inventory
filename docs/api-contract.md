# Frontend API & Supabase Contract

This document defines every endpoint and RPC needed by the React dashboard.
The frontend never performs multi-table mutations directly and never embeds database credentials or `SUPABASE_SERVICE_ROLE_KEY`.

---

## Part 1: Operational Inventory & Reporting (Supabase Postgres + RPCs)

### 1. `GET /rest/v1/v_current_stock_summary` (View)
Returns current eligible stock, near-expiry count (<= 7 days), and policy thresholds per blood group and component.
- **Query params**: `blood_group=eq.O+`, `blood_component=eq.Red blood cells`
- **Response item**:
  ```json
  {
    "category_id": 1,
    "blood_group": "O+",
    "blood_component": "Red blood cells",
    "available_units": 25,
    "near_expiry_7d": 5,
    "expired_in_stock": 0,
    "minimum_threshold": 15,
    "safety_stock": 10,
    "is_low_stock": false
  }
  ```

### 2. `GET /rest/v1/blood_units` (Table / Filtered Query)
Unit-level inventory listing with search and filtering.
- **Query params**: `status=eq.available`, `blood_unit_id=ilike.*...*`, `category_id=eq.1`, `order=expiry_at.asc`, `limit=50`, `offset=0`

### 3. `POST /rest/v1/rpc/receive_batch` (Atomic Transaction)
Validates and registers a receipt batch plus all individual blood units in one transaction.
- **Request**:
  ```json
  {
    "p_replenishment_ref": "SUP-NG-0000001",
    "p_blood_group": "O+",
    "p_blood_component": "Red blood cells",
    "p_supply_source": "Donation",
    "p_received_at": "2026-10-31",
    "p_storage_location": "Fridge-A1",
    "p_units": [
      {
        "unit_id": "UNIT-100001",
        "collection_date": "2026-10-30",
        "expiry_date": "2026-12-11"
      }
    ]
  }
  ```
- **Errors**: `409` on duplicate `replenishment_ref` or `unit_id`; `400` if `units` count does not match or `expiry_date <= collection_date`.

### 4. `POST /rest/v1/rpc/issue_unit` (Atomic Transaction with Row Lock)
Issues an eligible unit (`FOR UPDATE` lock). Rejects expired, already-issued, or disposed units.
- **Request**:
  ```json
  {
    "p_unit_id": "UNIT-100001",
    "p_issued_at": "2026-10-31",
    "p_request_id": null,
    "p_actor": "dashboard_operator"
  }
  ```
- **Errors**: `404` unit not found; `409` unit already issued/disposed or expired.

### 5. `POST /rest/v1/rpc/dispose_unit` (Atomic Transaction with Row Lock)
Records unit disposal (`Expired`, `Damage`, `Storage issue`, `Temperature excursion`, `Other documented reason`) and prevents future issue.
- **Request**:
  ```json
  {
    "p_unit_id": "UNIT-100001",
    "p_disposed_at": "2026-10-31",
    "p_reason": "Expired",
    "p_actor": "dashboard_operator"
  }
  ```

### 6. `GET /rest/v1/daily_inventory_ledger` (Materialized/View)
Historical daily ledger (`Date + Blood_Group + Blood_Component`) for charts and reconciliation.

### 7. `GET /rest/v1/rpc/get_wastage_report`
Aggregated loss metrics by month, component, and disposal reason, plus waste-to-receipts rate.
- **Request**: `{ "p_start_date": "2026-01-01", "p_end_date": "2026-10-31", "p_blood_component": null }`

### 8. `GET /rest/v1/stock_policies` & `PATCH /rest/v1/stock_policies`
Read and update category thresholds (`minimum_stock`, `safety_stock`, `near_expiry_days`, `lead_time_days`).

### 9. `GET /rest/v1/audit_events`
Recent operational audit log entries ordered by `created_at.desc`.

---

## Part 2: AI Forecasting & Inventory Intelligence (Python FastAPI Service)

Base URL: `VITE_AI_API_BASE_URL` (e.g. `http://localhost:8000` locally).

### 1. `GET /health`
Service readiness check. Returns `200 OK` with `{ "status": "ok", "model_version": "..." }`.

### 2. `GET /forecasts`
Retrieve 7-day daily demand forecast for a category and origin date.
- **Query params**: `origin=2026-10-31&blood_group=O%2B&blood_component=Red%20blood%20cells`
- **Response (`200`)**:
  ```json
  {
    "origin": "2026-10-31",
    "blood_group": "O+",
    "blood_component": "Red blood cells",
    "model_version": "seasonal-naive-v1",
    "generated_at": "2026-10-31T23:55:00Z",
    "stale": false,
    "data_source": "synthetic_demo",
    "daily_predictions": [
      { "date": "2026-11-01", "horizon": 1, "predicted_units": 7.0 },
      { "date": "2026-11-02", "horizon": 2, "predicted_units": 8.0 }
    ],
    "total_next_7_days": 49.0
  }
  ```

### 3. `POST /forecast-runs`
Trigger a forecast refresh across all 32 categories for a given `origin` date and persist results to `forecast_runs` / `forecast_values`.
- **Request**: `{ "origin": "2026-10-31" }`
- **Response (`201`)**: `{ "run_id": "...", "origin": "2026-10-31", "model_version": "...", "categories_processed": 32 }`

### 4. `GET /alerts`
Returns active low-stock warnings, 7-day projected shortages (time-phased daily simulation), and unit-level expiry alerts.
- **Query params**: `as_of=2026-10-31&blood_group=...&blood_component=...`
- **Response (`200`)**:
  ```json
  {
    "as_of": "2026-10-31",
    "low_stock": [],
    "projected_shortages": [],
    "expiry_alerts": []
  }
  ```

### 5. `GET /recommendations`
Returns 7-day replenishment recommendations per category using the constrained planning equation:
`max(0, forecast_demand + safety_stock + expected_losses - current_eligible_stock - expected_incoming_supply)`.
- **Query params**: `as_of=2026-10-31&blood_group=...&blood_component=...`
