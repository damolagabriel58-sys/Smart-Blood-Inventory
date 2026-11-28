# Smart Blood Bank Inventory Management System

Decision-support platform for blood bank inventory tracking, expiry monitoring, wastage analysis, demand forecasting, and replenishment planning.

## Repository Structure

```text
smart-blood-bank/
├── frontend/               # React + Vite + TypeScript dashboard (deployed to Vercel)
├── supabase/
│   ├── migrations/         # PostgreSQL schema, constraints, views, and atomic RPCs
│   └── seed/               # V2 synthetic dataset importer and reconciliation verifier
├── ml/
│   ├── api/                # FastAPI service for forecasting and inventory intelligence
│   ├── notebooks/          # Exploratory data analysis and model comparison
│   ├── src/                # Shared feature engineering, prediction, and inventory rules
│   └── artifacts/          # Versioned trained model artifacts
├── data/
│   └── raw/                # Coherent Synthetic Data V2 CSVs (read-only)
└── docs/
    └── api-contract.md     # Full endpoint & RPC contract for frontend, Supabase, and AI
```

## Quick Start

1. Copy `.env.example` to `.env` (and `frontend/.env.local` for Vite).
2. Apply `supabase/migrations/001_initial_schema.sql` and `002_inventory_rpcs.sql` to your Supabase Postgres instance.
3. Place the 5 V2 CSVs in `data/raw/` and run `python supabase/seed/import_v2.py`.
4. Start the Python AI service:
   ```bash
   cd ml/api
   pip install -r requirements.txt
   uvicorn main:app --reload --port 8000
   ```
5. Start the frontend:
   ```bash
   cd frontend
   npm install
   npm run dev
   ```
