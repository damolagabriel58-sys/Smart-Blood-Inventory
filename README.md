# Smart Blood Bank Inventory Management System Using AI

Decision-support platform for blood bank inventory tracking, expiry monitoring, wastage analysis, 7-day AI demand forecasting, counterfactual policy simulation, and replenishment planning.

## Architecture & Repository Structure

```text
smart-blood-bank/
├── frontend/               # React + Vite + TypeScript dashboard (Recharts + TanStack Query)
├── supabase/
│   ├── migrations/         # PostgreSQL schema, atomic FEFO RPCs, RLS & anon grants (001-003)
│   └── seed/               # Coherent Synthetic Data V3 importer & reconciliation verifier (import_v3.py)
├── ml/
│   ├── api/                # FastAPI service (forecasts, model comparison, KPIs, alerts, replenishment, automation, simulation)
│   ├── src/                # V3 inference loader (predict.py), deterministic rules & FEFO policy simulator (inventory_rules.py)
│   └── tests/              # Automated pytest acceptance suite (test_acceptance.py)
├── models/                 # Trained V3 bundles (Gradient_Boosting.joblib, Random_Forest.joblib, SARIMAX.joblib)
├── notebooks/              # V3 EDA, preprocessing, feature engineering, SARIMAX, Random Forest, Gradient Boosting
├── reports/v3/             # V3 validation metrics, candidate logs, and feature importances
├── data/raw/               # Coherent Synthetic Data V3 CSVs (2024-01-01 to 2026-10-31)
└── docs/
    └── api-contract.md     # Endpoint & Supabase RPC contract
```

## Quick Start

1. Copy `.env.example` to `.env` (and configure `frontend/.env.local` for Vite + `ml/api/.env` for FastAPI).
2. Apply Supabase PostgreSQL migrations in order:
   - `supabase/migrations/001_initial_schema.sql`
   - `supabase/migrations/002_inventory_rpcs.sql`
   - `supabase/migrations/003_rls_and_grants.sql`
3. Seed the V3 dataset and verify reconciliation:
   ```bash
   python supabase/seed/import_v3.py
   ```
4. Start the Python AI service:
   ```bash
   cd ml/api
   pip install -r requirements.txt
   uvicorn main:app --reload --port 8000
   ```
5. Start the React frontend:
   ```bash
   cd frontend
   npm install
   npm run dev
   ```
6. Run the acceptance test suite:
   ```bash
   python -m pytest ml/tests/test_acceptance.py -v
   ```
