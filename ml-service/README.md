## ML service

Run from this folder:

```powershell
python run.py
```

Artifact lookup order:

1. `ml-service/at_risk_student_model.onnx`
2. `ml-service/scaler.joblib`
3. `ml-service/scaler.json`
4. project root `at_risk_student_model.onnx`
5. project root `scaler.joblib`
6. project root `scaler.json`

The service expects the five `student_course_performance` input features in this exact order:

1. `assignments_avg`
2. `quizzes_avg`
3. `attendance_pct`
4. `midterm_score`
5. `study_hours_per_week`

When `scaler.json` is present, the service uses it directly and applies the saved
mean/scale values without depending on a scikit-learn runtime. If the JSON file is
missing, it falls back to `scaler.joblib`.
