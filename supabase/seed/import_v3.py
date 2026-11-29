"""
Deterministic V3 dataset importer and reconciliation verifier.
Truncates existing operational tables (V2) and loads V3 CSVs cleanly.

Usage:
    python supabase/seed/import_v3.py --data-dir data/raw
"""

from __future__ import annotations

import argparse
import os
from pathlib import Path

import pandas as pd
import psycopg
from dotenv import load_dotenv


EXPECTED_V3_TOTALS = {
    "receipt_units": 46_032,
    "issued_units": 44_432,
    "wasted_units": 1_492,
    "available_units": 108,
    "daily_requests_rows": 33_120,
}


def load_category_map(conn: psycopg.Connection) -> dict[tuple[str, str], int]:
    rows = conn.execute("SELECT id, blood_group, blood_component FROM blood_categories").fetchall()
    return {(r[1], r[2]): r[0] for r in rows}


def import_v3(data_dir: Path, database_url: str) -> None:
    df_demand = pd.read_csv(data_dir / "01_Historical_Blood_Demand_and_Utilisation.csv")
    df_units = pd.read_csv(data_dir / "02_Blood_Unit_Inventory.csv")
    df_receipts = pd.read_csv(data_dir / "03_Blood_Collection_and_Replenishment.csv")
    df_waste = pd.read_csv(data_dir / "04_Blood_Expiry_and_Wastage.csv")

    with psycopg.connect(database_url) as conn:
        cat_map = load_category_map(conn)

        with conn.transaction():
            with conn.cursor() as cur:
                # Clear V2 operational data while keeping blood_categories and stock_policies intact
                cur.execute(
                    """
                    TRUNCATE TABLE
                        disposal_events,
                        issue_events,
                        blood_units,
                        receipt_batches,
                        daily_requests,
                        forecast_values,
                        forecast_runs,
                        audit_events
                    RESTART IDENTITY CASCADE
                    """
                )

                # 1. Receipt batches
                cur.executemany(
                    """
                    INSERT INTO receipt_batches (replenishment_ref, category_id, received_at, supply_source, quantity)
                    VALUES (%s, %s, %s, %s, %s)
                    """,
                    [
                        (
                            row["Replenishment_Ref"],
                            cat_map[(row["Blood_Group"], row["Blood_Component"])],
                            row["Date_Received"],
                            row["Supply_Source"],
                            int(row["Units_Received"]),
                        )
                        for _, row in df_receipts.iterrows()
                    ],
                )

                # 2. Blood units
                cur.executemany(
                    """
                    INSERT INTO blood_units (
                        unit_id, replenishment_ref, category_id, collection_at,
                        expiry_at, storage_location, receipt_at, status
                    )
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                    """,
                    [
                        (
                            row["Blood_Unit_ID"],
                            row["Replenishment_Ref"],
                            cat_map[(row["Blood_Group"], row["Blood_Component"])],
                            row["Collection_Date"],
                            row["Expiry_Date"],
                            row["Storage_Location"],
                            row["Receipt_Date"],
                            str(row["Current_Status"]).strip().lower(),
                        )
                        for _, row in df_units.iterrows()
                    ],
                )

                # 3. Daily requests
                cur.executemany(
                    """
                    INSERT INTO daily_requests (
                        category_id, request_date, units_requested, units_issued, units_unfulfilled, shortage_flag
                    )
                    VALUES (%s, %s, %s, %s, %s, %s)
                    """,
                    [
                        (
                            cat_map[(row["Blood_Group"], row["Blood_Component"])],
                            row["Date"],
                            int(row["Units_Requested"]),
                            int(row["Units_Issued"]),
                            int(row["Units_Unfulfilled"]),
                            int(row["Shortage_Flag"]),
                        )
                        for _, row in df_demand.iterrows()
                    ],
                )

                # 4. Issue events (units with non-null Issue_Date)
                issued_df = df_units[df_units["Issue_Date"].notna()]
                cur.executemany(
                    """
                    INSERT INTO issue_events (unit_id, issued_at)
                    VALUES (%s, %s)
                    """,
                    [(row["Blood_Unit_ID"], row["Issue_Date"]) for _, row in issued_df.iterrows()],
                )

                # 5. Disposal events
                cur.executemany(
                    """
                    INSERT INTO disposal_events (unit_id, disposed_at, reason)
                    VALUES (%s, %s, %s)
                    """,
                    [
                        (row["Blood_Unit_ID"], row["Disposal_Date"], row["Disposal_Reason"])
                        for _, row in df_waste.iterrows()
                    ],
                )

        # Reconciliation checks
        counts = {
            "receipt_units": conn.execute("SELECT COUNT(*) FROM blood_units").fetchone()[0],
            "issued_units": conn.execute("SELECT COUNT(*) FROM issue_events").fetchone()[0],
            "wasted_units": conn.execute("SELECT COUNT(*) FROM disposal_events").fetchone()[0],
            "available_units": conn.execute(
                "SELECT COUNT(*) FROM blood_units WHERE status = 'available'"
            ).fetchone()[0],
            "daily_requests_rows": conn.execute("SELECT COUNT(*) FROM daily_requests").fetchone()[0],
        }

        for key, expected in EXPECTED_V3_TOTALS.items():
            actual = counts[key]
            assert actual == expected, f"Reconciliation mismatch for {key}: expected {expected}, got {actual}"

        print("V3 seed import and reconciliation passed:", counts)


def main() -> None:
    load_dotenv()
    parser = argparse.ArgumentParser(description="Import V3 blood bank CSVs into PostgreSQL")
    parser.add_argument("--data-dir", type=Path, default=Path("data/raw"))
    args = parser.parse_args()

    database_url = os.environ.get("DATABASE_URL")
    if not database_url:
        raise RuntimeError("DATABASE_URL environment variable is required")

    import_v3(args.data_dir, database_url)


if __name__ == "__main__":
    main()
