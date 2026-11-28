# ML & Forecasting Service (`ml/`)

This workspace contains the data science pipeline and the FastAPI AI microservice.

## Chronological Validation Split
- **Train**: `2024-01-01` to `2025-12-31`
- **Validation**: `2026-01-01` to `2026-04-30`
- **Final Held-out Test**: `2026-05-01` to `2026-10-31`

## Candidate Models
1. Seasonal Naive baseline (7-day weekly repeat)
2. ARIMA / SARIMA (`statsmodels`)
3. Random Forest Regressor (`scikit-learn`)
4. Gradient Boosting Regressor (`scikit-learn`)

## Handover Rule
All feature calculations live in `ml/src/feature_engineering.py` and are imported by both training scripts and `ml/api/`. Never duplicate feature logic in the frontend.
