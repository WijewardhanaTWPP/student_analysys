import json
import re
import sys
from pathlib import Path
from typing import Any

SERVICE_DIR = Path(__file__).resolve().parent
LOCAL_DEPS_DIR = SERVICE_DIR / ".deps"
if LOCAL_DEPS_DIR.exists():
    sys.path.insert(0, str(LOCAL_DEPS_DIR))

import joblib
import numpy as np
import numpy.core as np_core

import onnxruntime as ort
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel

sys.modules.setdefault("numpy._core", np_core)


DEFAULT_FEATURE_COLUMNS = [
    "assignments_avg",
    "quizzes_avg",
    "attendance_pct",
    "midterm_score",
    "study_hours_per_week",
]
MODEL_FILENAME = "at_risk_student_model.onnx"
SCALER_FILENAME = "scaler.joblib"
SCALER_METADATA_FILENAME = "scaler.json"
PROJECT_ROOT = SERVICE_DIR.parent
SEARCH_DIRS = [SERVICE_DIR, PROJECT_ROOT]

app = FastAPI(title="Student At-Risk Prediction Service", version="1.1.0")

model_session: ort.InferenceSession | None = None
model_input_name: str | None = None
scaler: Any = None
scaler_metadata: dict[str, Any] | None = None
feature_columns = DEFAULT_FEATURE_COLUMNS.copy()
load_error: str | None = None
model_path: Path | None = None
scaler_path: Path | None = None
scaler_metadata_path: Path | None = None
scaler_source = "unavailable"


class PredictionRequest(BaseModel):
    performance_id: int | None = None
    enrollment_id: int | None = None
    student_id: int | None = None
    course_id: int | None = None
    term_id: int | None = None
    assignments_avg: float
    quizzes_avg: float
    attendance_pct: float
    midterm_score: float
    study_hours_per_week: float


def resolve_artifact(filename: str) -> Path:
    for directory in SEARCH_DIRS:
        candidate = directory / filename
        if candidate.exists():
            return candidate

    raise FileNotFoundError(
        f"Unable to find {filename}. Expected it in {SERVICE_DIR} or {PROJECT_ROOT}."
    )


def resolve_optional_artifact(filename: str) -> Path | None:
    for directory in SEARCH_DIRS:
        candidate = directory / filename
        if candidate.exists():
            return candidate

    return None


def canonicalize_feature_name(value: str) -> str:
    normalized = value.strip().lower().replace("%", " pct ")
    normalized = re.sub(r"[^a-z0-9]+", "_", normalized)
    return normalized.strip("_")


def load_scaler_metadata(path: Path | None) -> dict[str, Any] | None:
    if path is None:
        return None

    raw_metadata = json.loads(path.read_text(encoding="utf-8"))
    mean = raw_metadata.get("mean")
    scale = raw_metadata.get("scale")

    if not isinstance(mean, list) or not isinstance(scale, list) or len(mean) != len(scale):
        raise ValueError("scaler.json must include matching mean and scale arrays.")

    raw_feature_names = raw_metadata.get("feature_names") or []
    resolved_columns = [canonicalize_feature_name(name) for name in raw_feature_names]
    if resolved_columns:
        if (
            len(resolved_columns) != len(DEFAULT_FEATURE_COLUMNS)
            or set(resolved_columns) != set(DEFAULT_FEATURE_COLUMNS)
        ):
            raise ValueError(
                "scaler.json feature_names do not match the expected prediction fields."
            )
    else:
        resolved_columns = DEFAULT_FEATURE_COLUMNS.copy()

    if len(mean) != len(resolved_columns):
        raise ValueError(
            "The scaler.json mean/scale arrays must match the number of prediction features."
        )

    return {
        "feature_columns": resolved_columns,
        "mean": np.asarray(mean, dtype=np.float32),
        "scale": np.asarray(scale, dtype=np.float32),
    }


def clamp(value: float, minimum: float, maximum: float) -> float:
    return min(maximum, max(minimum, value))


def derive_risk(probability: float) -> dict[str, float | bool | str]:
    risk_probability = round(clamp(float(probability), 0.0, 1.0), 4)

    predicted_risk_label = "Low"
    if risk_probability >= 0.65:
        predicted_risk_label = "High"
    elif risk_probability >= 0.35:
        predicted_risk_label = "Medium"

    return {
        "predicted_risk_label": predicted_risk_label,
        "risk_probability": risk_probability,
        "at_risk_prediction": risk_probability >= 0.5,
    }


def build_feature_array(payload: PredictionRequest) -> np.ndarray:
    return np.array(
        [[getattr(payload, column) for column in feature_columns]],
        dtype=np.float32,
    )


def scale_features(feature_array: np.ndarray) -> np.ndarray:
    if scaler is not None:
        transformed = scaler.transform(feature_array)
        return np.asarray(transformed, dtype=np.float32)

    if scaler_metadata is None:
        raise RuntimeError("No scaler is available for prediction.")

    safe_scale = np.where(scaler_metadata["scale"] == 0, 1.0, scaler_metadata["scale"])
    transformed = (feature_array - scaler_metadata["mean"]) / safe_scale
    return np.asarray(transformed, dtype=np.float32)


def extract_probability_candidate(output: Any, *, strict_float: bool) -> float | None:
    if isinstance(output, dict):
        priority_keys = ("1", 1, True, "true", "positive", "at_risk")
        for key in priority_keys:
            if key in output:
                candidate = extract_probability_candidate(output[key], strict_float=False)
                if candidate is not None:
                    return candidate

        for value in output.values():
            candidate = extract_probability_candidate(value, strict_float=strict_float)
            if candidate is not None:
                return candidate
        return None

    if isinstance(output, (list, tuple)):
        for item in output:
            candidate = extract_probability_candidate(item, strict_float=strict_float)
            if candidate is not None:
                return candidate
        return None

    array = np.asarray(output)
    if array.dtype.kind not in {"b", "i", "u", "f"} or array.size == 0:
        return None

    if strict_float and array.dtype.kind != "f":
        return None

    flattened = array.reshape(-1)
    if flattened.size == 1:
        return float(flattened[0])

    return float(flattened[-1])


def extract_probability(outputs: list[Any]) -> float:
    for strict_float in (True, False):
        for output in outputs:
            candidate = extract_probability_candidate(output, strict_float=strict_float)
            if candidate is not None:
                return candidate

    raise ValueError("The ONNX model output did not contain a usable probability value.")


def run_inference(scaled_features: np.ndarray) -> float:
    if model_session is None or model_input_name is None:
        raise RuntimeError("The ONNX model session is not loaded.")

    outputs = model_session.run(None, {model_input_name: scaled_features.astype(np.float32)})
    return extract_probability(outputs)


@app.on_event("startup")
def load_artifacts() -> None:
    global model_session
    global model_input_name
    global scaler
    global scaler_metadata
    global feature_columns
    global load_error
    global model_path
    global scaler_path
    global scaler_metadata_path
    global scaler_source

    try:
        model_path = resolve_artifact(MODEL_FILENAME)
        scaler_path = resolve_optional_artifact(SCALER_FILENAME)
        scaler_metadata_path = resolve_optional_artifact(SCALER_METADATA_FILENAME)

        model_session = ort.InferenceSession(
            str(model_path),
            providers=["CPUExecutionProvider"],
        )
        model_input_name = model_session.get_inputs()[0].name

        scaler_metadata = load_scaler_metadata(scaler_metadata_path)
        feature_columns = (
            scaler_metadata["feature_columns"].copy()
            if scaler_metadata is not None
            else DEFAULT_FEATURE_COLUMNS.copy()
        )

        scaler = None
        scaler_source = "unavailable"
        if scaler_metadata is not None:
            scaler_source = "json"
        elif scaler_path is not None:
            scaler = joblib.load(scaler_path)
            scaler_source = "joblib"

        if scaler is None and scaler_metadata is None:
            raise RuntimeError(
                "Unable to load scaler.joblib, and scaler.json was not available as a fallback."
            )

        load_error = None
    except Exception as exc:  # pragma: no cover - startup/runtime environment branch
        model_session = None
        model_input_name = None
        scaler = None
        scaler_metadata = None
        feature_columns = DEFAULT_FEATURE_COLUMNS.copy()
        scaler_source = "unavailable"
        load_error = str(exc)


@app.get("/health")
def health() -> dict[str, str | list[str]]:
    if load_error:
        return {"status": "error", "message": load_error}

    return {
        "status": "ok",
        "model": model_path.name if model_path else MODEL_FILENAME,
        "scaler": (
            scaler_metadata_path.name
            if scaler_source == "json" and scaler_metadata_path is not None
            else scaler_path.name
            if scaler_path is not None
            else SCALER_FILENAME
        ),
        "scaler_source": scaler_source,
        "features": feature_columns,
    }


@app.post("/predict")
def predict(payload: PredictionRequest) -> dict[str, float | bool | str]:
    if load_error or model_session is None or model_input_name is None:
        raise HTTPException(
            status_code=503,
            detail=load_error
            or "Model artifacts are not loaded. Check the .onnx and scaler files.",
        )

    feature_array = build_feature_array(payload)
    scaled_features = scale_features(feature_array)
    at_risk_probability = run_inference(scaled_features)
    risk_details = derive_risk(at_risk_probability)

    return {
        **risk_details,
        "anomaly_flag": payload.attendance_pct < 50 or payload.midterm_score < 35,
        "explanation": (
            "Predicted using the ONNX at-risk classifier "
            "(target: Total_Score < 65)."
        ),
        "model_version": model_path.name if model_path else MODEL_FILENAME,
    }
