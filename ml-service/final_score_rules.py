from __future__ import annotations

from dataclasses import dataclass


STUDY_REFERENCE_HOURS = 30.0
STUDY_CURVE_EXPONENT = 0.62

ACADEMIC_CORE_WEIGHTS = {
    "assignments": 0.4,
    "quizzes": 0.36,
    "midterm": 0.24,
}

BASELINE_WEIGHTS = {
    "academic_core": 0.85,
    "attendance": 0.11,
    "study": 0.04,
}

ENGAGEMENT_WEIGHTS = {
    "attendance": 0.78,
    "study": 0.22,
}

CORE_ACADEMIC_WEAKNESS_SETTINGS = {
    "low_score_threshold": 60.0,
    "very_low_score_threshold": 50.0,
    "low_count_penalty_max": 3.2,
    "very_low_count_penalty_max": 3.6,
}

MIDTERM_COLLAPSE_SETTINGS = {
    "coursework_strong_start": 76.0,
    "coursework_strong_end": 92.0,
    "negative_trend_start": 14.0,
    "negative_trend_end": 36.0,
    "weak_midterm_start": 50.0,
    "weak_midterm_end": 68.0,
    "gap_start": 20.0,
    "gap_end": 42.0,
    "max_penalty": 10.0,
}

STRONG_ACADEMIC_THRESHOLD = 80.0
WEAK_ACADEMIC_THRESHOLD = 55.0
DEFAULT_EXPLANATION = (
    "Final score estimated with advanced rules that prioritize assignments, quizzes, and attendance. "
    "Midterm performance validates the academic trend, and study hours act only as a capped modifier."
)


def clamp(value: float, minimum: float, maximum: float) -> float:
    return min(maximum, max(minimum, value))


def clamp01(value: float) -> float:
    return clamp(value, 0.0, 1.0)


def round_to(value: float, digits: int) -> float:
    return round(value, digits)


def to_bounded_score(value: float) -> float:
    try:
        numeric = float(value)
    except (TypeError, ValueError):
        return 0.0

    return clamp(numeric, 0.0, 100.0)


def to_positive_number(value: float) -> float:
    try:
        numeric = float(value)
    except (TypeError, ValueError):
        return 0.0

    return max(numeric, 0.0)


def average(values: list[float]) -> float:
    return sum(values) / len(values)


def scale_between(value: float, start: float, end: float) -> float:
    if end <= start:
        return 1.0 if value >= end else 0.0

    return clamp01((value - start) / (end - start))


def inverse_scale(value: float, start: float, end: float) -> float:
    return 1.0 - scale_between(value, start, end)


# Early hours matter the most, and the curve gradually flattens as study time rises toward 30 hours.
def normalize_study_hours(hours: float) -> float:
    effective_hours = clamp(to_positive_number(hours), 0.0, STUDY_REFERENCE_HOURS)
    normalized_ratio = effective_hours / STUDY_REFERENCE_HOURS

    return (normalized_ratio**STUDY_CURVE_EXPONENT) * 100.0


def classify_academic_band(value: float) -> str:
    if value < 45:
        return "weak"
    if value < 60:
        return "fragile"
    if value < 75:
        return "developing"
    if value < 88:
        return "strong"
    return "excellent"


def classify_attendance_band(value: float) -> str:
    if value < 55:
        return "low"
    if value < 75:
        return "watch"
    if value < 90:
        return "steady"
    return "strong"


def classify_study_band(value: float) -> str:
    if value < 25:
        return "low"
    if value < 55:
        return "limited"
    if value < 78:
        return "steady"
    if value < 92:
        return "strong"
    return "very-strong"


@dataclass
class FinalScoreDetails:
    predicted_final_score: float
    explanation: str


def _add_reason(reasons: list[tuple[float, str]], magnitude: float, text: str) -> None:
    if magnitude < 0.35:
        return

    reasons.append((round_to(magnitude, 4), text))


def _build_explanation(reasons: list[tuple[float, str]]) -> str:
    unique_reasons: list[str] = []

    for _priority, text in sorted(reasons, key=lambda item: item[0], reverse=True):
        if text not in unique_reasons:
            unique_reasons.append(text)

    if not unique_reasons:
        return DEFAULT_EXPLANATION

    return f"Final score estimated with advanced rules: {'; '.join(unique_reasons[:3])}."


def _derive_features(payload) -> dict[str, float | int | str | list[float]]:
    assignments_avg = to_bounded_score(payload.assignments_avg)
    quizzes_avg = to_bounded_score(payload.quizzes_avg)
    attendance_pct = to_bounded_score(payload.attendance_pct)
    midterm_score = to_bounded_score(payload.midterm_score)
    raw_study_hours = to_positive_number(payload.study_hours_per_week)
    effective_study_hours = clamp(raw_study_hours, 0.0, STUDY_REFERENCE_HOURS)
    study_hours_score = normalize_study_hours(effective_study_hours)

    academic_values = [assignments_avg, quizzes_avg, midterm_score]
    coursework_average = average([assignments_avg, quizzes_avg])
    academic_core = (
        assignments_avg * ACADEMIC_CORE_WEIGHTS["assignments"]
        + quizzes_avg * ACADEMIC_CORE_WEIGHTS["quizzes"]
        + midterm_score * ACADEMIC_CORE_WEIGHTS["midterm"]
    )
    dominant_academic_average = average(academic_values)
    priority_average = average([assignments_avg, quizzes_avg, attendance_pct])
    engagement_score = (
        attendance_pct * ENGAGEMENT_WEIGHTS["attendance"]
        + study_hours_score * ENGAGEMENT_WEIGHTS["study"]
    )
    academic_min = min(academic_values)
    academic_max = max(academic_values)
    consistency_gap = academic_max - academic_min
    trend_delta = midterm_score - coursework_average
    strong_academic_count = sum(value >= STRONG_ACADEMIC_THRESHOLD for value in academic_values)
    weak_academic_count = sum(value <= WEAK_ACADEMIC_THRESHOLD for value in academic_values)
    low_core_academic_count = sum(
        value < CORE_ACADEMIC_WEAKNESS_SETTINGS["low_score_threshold"] for value in academic_values
    )
    very_low_core_academic_count = sum(
        value < CORE_ACADEMIC_WEAKNESS_SETTINGS["very_low_score_threshold"] for value in academic_values
    )

    return {
        "assignments_avg": assignments_avg,
        "quizzes_avg": quizzes_avg,
        "attendance_pct": attendance_pct,
        "midterm_score": midterm_score,
        "raw_study_hours": raw_study_hours,
        "effective_study_hours": effective_study_hours,
        "study_hours_score": study_hours_score,
        "coursework_average": coursework_average,
        "academic_core": academic_core,
        "dominant_academic_average": dominant_academic_average,
        "priority_average": priority_average,
        "engagement_score": engagement_score,
        "academic_values": academic_values,
        "academic_min": academic_min,
        "academic_max": academic_max,
        "consistency_gap": consistency_gap,
        "trend_delta": trend_delta,
        "strong_academic_count": strong_academic_count,
        "weak_academic_count": weak_academic_count,
        "low_core_academic_count": low_core_academic_count,
        "very_low_core_academic_count": very_low_core_academic_count,
        "academic_band": classify_academic_band(academic_core),
        "attendance_band": classify_attendance_band(attendance_pct),
        "study_band": classify_study_band(study_hours_score),
    }


def _compute_baseline_score(features: dict[str, float | int | str | list[float]]) -> float:
    return (
        float(features["academic_core"]) * BASELINE_WEIGHTS["academic_core"]
        + float(features["attendance_pct"]) * BASELINE_WEIGHTS["attendance"]
        + float(features["study_hours_score"]) * BASELINE_WEIGHTS["study"]
    )


def _compute_scenario_modifiers(
    features: dict[str, float | int | str | list[float]],
    reasons: list[tuple[float, str]],
) -> float:
    # Coursework remains the strongest ongoing evidence in the middle of the semester.
    strong_coursework_bonus = 4.2 * scale_between(float(features["coursework_average"]), 76.0, 95.0)
    weak_coursework_penalty = 6.4 * inverse_scale(float(features["coursework_average"]), 44.0, 66.0)

    # Midterm acts as a recovery/validation signal rather than replacing the coursework trend.
    midterm_recovery_bonus = scale_between(float(features["trend_delta"]), 5.0, 24.0) * (
        1.4 + 2.0 * inverse_scale(float(features["coursework_average"]), 54.0, 76.0)
    )
    midterm_warning_penalty = scale_between(-float(features["trend_delta"]), 5.0, 24.0) * (
        1.7 + 2.1 * scale_between(float(features["coursework_average"]), 68.0, 90.0)
    )
    # Strong coursework followed by a weak midterm is a separate warning pattern and should pull harder.
    midterm_collapse_penalty = MIDTERM_COLLAPSE_SETTINGS["max_penalty"] * scale_between(
        float(features["coursework_average"]),
        MIDTERM_COLLAPSE_SETTINGS["coursework_strong_start"],
        MIDTERM_COLLAPSE_SETTINGS["coursework_strong_end"],
    ) * scale_between(
        -float(features["trend_delta"]),
        MIDTERM_COLLAPSE_SETTINGS["negative_trend_start"],
        MIDTERM_COLLAPSE_SETTINGS["negative_trend_end"],
    ) * inverse_scale(
        float(features["midterm_score"]),
        MIDTERM_COLLAPSE_SETTINGS["weak_midterm_start"],
        MIDTERM_COLLAPSE_SETTINGS["weak_midterm_end"],
    ) * scale_between(
        float(features["consistency_gap"]),
        MIDTERM_COLLAPSE_SETTINGS["gap_start"],
        MIDTERM_COLLAPSE_SETTINGS["gap_end"],
    )

    # Consistency increases confidence, while split academic signals keep the estimate conservative.
    alignment_bonus = (
        1.8
        * scale_between(float(features["academic_min"]), 72.0, 92.0)
        * inverse_scale(float(features["consistency_gap"]), 8.0, 26.0)
    )
    fragility_penalty = (
        2.6
        * inverse_scale(float(features["academic_min"]), 42.0, 66.0)
        * scale_between(float(features["consistency_gap"]), 16.0, 46.0)
    )
    extreme_split_penalty = (
        1.35
        * inverse_scale(float(features["academic_min"]), 38.0, 58.0)
        * scale_between(float(features["academic_max"]), 82.0, 100.0)
    )
    # If one or two core academic scores are weak, pull the estimate down more than before.
    low_core_academic_penalty = CORE_ACADEMIC_WEAKNESS_SETTINGS["low_count_penalty_max"] * scale_between(
        float(features["low_core_academic_count"]), 0.0, 2.0
    ) * (0.72 + 0.28 * inverse_scale(float(features["academic_min"]), 48.0, 66.0))
    very_low_core_academic_penalty = CORE_ACADEMIC_WEAKNESS_SETTINGS["very_low_count_penalty_max"] * scale_between(
        float(features["very_low_core_academic_count"]), 0.0, 2.0
    ) * (0.68 + 0.32 * inverse_scale(float(features["academic_min"]), 35.0, 52.0))

    # Attendance behaves like a reliability signal, and study hours only provide a small bounded nudge.
    attendance_support_bonus = (
        1.6
        * scale_between(float(features["attendance_pct"]), 84.0, 100.0)
        * scale_between(float(features["academic_core"]), 66.0, 90.0)
    )
    attendance_reliability_penalty = 5.0 * inverse_scale(
        float(features["attendance_pct"]), 54.0, 80.0
    ) * (0.6 + 0.4 * inverse_scale(float(features["academic_core"]), 70.0, 90.0))
    study_bonus = 1.35 * scale_between(float(features["study_hours_score"]), 55.0, 92.0) * (
        0.75 + 0.25 * scale_between(float(features["academic_core"]), 60.0, 88.0)
    )
    study_penalty = 1.55 * inverse_scale(float(features["study_hours_score"]), 18.0, 44.0) * (
        0.75 + 0.25 * inverse_scale(float(features["academic_core"]), 68.0, 88.0)
    )

    _add_reason(reasons, strong_coursework_bonus, "strong assignment and quiz performance anchored the estimate")
    _add_reason(reasons, weak_coursework_penalty, "weak assignment and quiz performance kept the estimate conservative")
    _add_reason(reasons, midterm_recovery_bonus, "the midterm provided a meaningful recovery signal")
    if midterm_collapse_penalty >= 0.6:
        _add_reason(
            reasons,
            midterm_collapse_penalty,
            "strong coursework was moderated because the midterm was a significant warning signal",
        )
    else:
        _add_reason(reasons, midterm_warning_penalty, "the midterm trailed the coursework trend and reduced confidence")
    _add_reason(reasons, alignment_bonus, "the academic measures were well aligned, which improved confidence")
    _add_reason(reasons, max(fragility_penalty, extreme_split_penalty), "mixed academic signals kept the estimate cautious")
    _add_reason(
        reasons,
        low_core_academic_penalty + very_low_core_academic_penalty,
        "one or more core academic scores were weak and pulled the estimate down",
    )
    _add_reason(reasons, attendance_reliability_penalty, "attendance reduced the estimate as a reliability signal")
    _add_reason(reasons, attendance_support_bonus, "strong attendance supported the estimate without dominating it")
    _add_reason(reasons, study_bonus, "steady study habits added only a small positive adjustment")
    _add_reason(reasons, study_penalty, "low study time slightly limited the estimate")

    return (
        strong_coursework_bonus
        - weak_coursework_penalty
        + midterm_recovery_bonus
        - midterm_warning_penalty
        - midterm_collapse_penalty
        + alignment_bonus
        - fragility_penalty
        - extreme_split_penalty
        - low_core_academic_penalty
        - very_low_core_academic_penalty
        + attendance_support_bonus
        - attendance_reliability_penalty
        + study_bonus
        - study_penalty
    )


def _apply_guardrails(
    score: float,
    features: dict[str, float | int | str | list[float]],
    reasons: list[tuple[float, str]],
) -> float:
    adjusted_score = score

    # Strong academic evidence should remain the main driver even if engagement is imperfect.
    strong_evidence_strength = (
        scale_between(float(features["academic_core"]), 78.0, 92.0)
        * scale_between(float(features["academic_min"]), 68.0, 86.0)
        * (0.7 + 0.15 * max(int(features["strong_academic_count"]) - 1, 0))
    )
    protection_anchor = float(features["academic_core"]) * 0.65 + float(features["academic_min"]) * 0.35
    protected_floor = (
        protection_anchor
        - 1.6
        - 3.2 * inverse_scale(float(features["attendance_pct"]), 50.0, 78.0)
        - 1.2 * inverse_scale(float(features["study_hours_score"]), 18.0, 44.0)
    )

    if strong_evidence_strength > 0 and adjusted_score < protected_floor:
        protection_lift = (protected_floor - adjusted_score) * strong_evidence_strength
        adjusted_score += protection_lift
        _add_reason(
            reasons,
            protection_lift + 0.6 * strong_evidence_strength,
            "strong academic evidence outweighed weaker engagement signals",
        )

    # Engagement can support a weak profile, but it cannot turn weak academic evidence into a strong result.
    weak_evidence_strength = (
        inverse_scale(float(features["academic_core"]), 58.0, 68.0)
        * inverse_scale(float(features["coursework_average"]), 52.0, 66.0)
        * (0.7 + 0.15 * max(int(features["weak_academic_count"]) - 1, 0))
    )
    protected_ceiling = (
        float(features["academic_core"])
        + 4.5
        + 2.6 * scale_between(float(features["trend_delta"]), 5.0, 24.0)
        + 1.4 * scale_between(float(features["attendance_pct"]), 84.0, 100.0)
        + 0.8 * scale_between(float(features["study_hours_score"]), 72.0, 100.0)
    )

    if weak_evidence_strength > 0 and adjusted_score > protected_ceiling:
        ceiling_drop = (adjusted_score - protected_ceiling) * weak_evidence_strength
        adjusted_score -= ceiling_drop
        _add_reason(
            reasons,
            ceiling_drop + 0.6 * weak_evidence_strength,
            "good attendance and study habits could not fully offset weak academic results",
        )

    return adjusted_score


def estimate_final_score_details(payload) -> FinalScoreDetails:
    features = _derive_features(payload)
    reasons: list[tuple[float, str]] = []

    predicted_final_score = _compute_baseline_score(features)
    predicted_final_score += _compute_scenario_modifiers(features, reasons)
    predicted_final_score = _apply_guardrails(predicted_final_score, features, reasons)
    predicted_final_score = round_to(clamp(predicted_final_score, 0.0, 100.0), 2)

    return FinalScoreDetails(
        predicted_final_score=predicted_final_score,
        explanation=_build_explanation(reasons),
    )


def estimate_final_score(payload) -> float:
    return estimate_final_score_details(payload).predicted_final_score
