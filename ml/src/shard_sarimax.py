"""
Splits models/SARIMAX.joblib into 32 lightweight per-category shards under
models/sarimax_shards/ so production runtimes (e.g. 512 MB RAM containers)
only load the requested category instead of unpacking all 32 statsmodels
state-space objects (~510 MB RAM) into memory at once.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

import joblib

REPO_ROOT = Path(__file__).resolve().parents[2]
SARIMAX_BUNDLE_PATH = REPO_ROOT / "models" / "SARIMAX.joblib"
SHARDS_DIR = REPO_ROOT / "models" / "sarimax_shards"


def category_slug(blood_group: str, blood_component: str) -> str:
    bg = blood_group.replace("+", "_pos").replace("-", "_neg")
    comp = re.sub(r"[^a-z0-9]+", "_", blood_component.lower()).strip("_")
    return f"{bg}__{comp}"


def shard_sarimax_bundle() -> Path:
    if not SARIMAX_BUNDLE_PATH.exists():
        raise FileNotFoundError(f"SARIMAX bundle not found at {SARIMAX_BUNDLE_PATH}")

    SHARDS_DIR.mkdir(parents=True, exist_ok=True)
    bundle = joblib.load(SARIMAX_BUNDLE_PATH)
    models = bundle.get("models", {})
    scaling = bundle.get("scaling", {})

    meta = {
        "dataset": str(bundle.get("dataset", "V3")),
        "cutoff": str(bundle.get("cutoff", "2026-10-31")),
        "horizon": int(bundle.get("horizon", 7)),
        "method": str(bundle.get("method", "SARIMAX")),
        "categories": len(models),
    }
    (SHARDS_DIR / "meta.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")

    for (bg, comp), fit in models.items():
        slug = category_slug(bg, comp)
        out_path = SHARDS_DIR / f"{slug}.joblib"
        joblib.dump(
            {
                "fit": fit,
                "scaling": scaling,
                "dataset": meta["dataset"],
                "cutoff": meta["cutoff"],
            },
            out_path,
            compress=3,
        )

    return SHARDS_DIR


if __name__ == "__main__":
    out = shard_sarimax_bundle()
    print(f"Sharded SARIMAX categories into {out}")
