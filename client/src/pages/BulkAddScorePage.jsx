import { useState, useRef, useEffect } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import * as XLSX from "xlsx";
import { useAuth } from "../context/AuthContext";

const SCORE_TYPES = [
  { value: "assignments_avg",      label: "Assignments Average",  range: "0 – 100", max: 100 },
  { value: "quizzes_avg",          label: "Quizzes Average",      range: "0 – 100", max: 100 },
  { value: "attendance_pct",       label: "Attendance %",         range: "0 – 100", max: 100 },
  { value: "midterm_score",        label: "Midterm Score",        range: "0 – 100", max: 100 },
  { value: "study_hours_per_week", label: "Study Hours / Week",   range: "0 – 40",  max: 40  }
];

const COLUMN_MAP = {
  "Admission No":     "admission_no",
  "Admission Number": "admission_no",
  "AdmissionNo":      "admission_no",
  "admission_no":     "admission_no",
  "Score":            "score",
  "Value":            "score",
  "Hours":            "score",
  "score":            "score"
};

function parseExcelFile(buffer) {
  let wb;
  try {
    wb = XLSX.read(buffer, { type: "array", cellDates: true });
  } catch {
    return { error: "Could not read the file. Make sure it is a valid Excel workbook." };
  }

  const sheetName = wb.SheetNames[0];
  if (!sheetName) return { error: "The workbook has no sheets." };

  const sheet = wb.Sheets[sheetName];
  const rawRows = XLSX.utils.sheet_to_json(sheet, { defval: "", raw: false });

  if (rawRows.length === 0) {
    return { error: "The sheet is empty or has no data rows after the header." };
  }

  const mappedRows = rawRows.map((rawRow) => {
    const mapped = {};
    for (const [key, value] of Object.entries(rawRow)) {
      const fieldName = COLUMN_MAP[key.trim()] ?? key.trim().toLowerCase().replace(/\s+/g, "_");
      mapped[fieldName] = value;
    }
    return mapped;
  });

  return { rows: mappedRows };
}

function downloadTemplate() {
  const headers = ["Admission No", "Score"];
  const examples = [
    ["ADM001", "85.50"],
    ["ADM002", "72.00"],
    ["ADM003", "91.25"]
  ];
  const ws = XLSX.utils.aoa_to_sheet([headers, ...examples]);
  ws["!cols"] = [{ wch: 18 }, { wch: 14 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Scores");
  XLSX.writeFile(wb, "bulk_scores_template.xlsx");
}

// ─── Icons ─────────────────────────────────────────────────────────────────────
function IconUpload() {
  return (
    <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="17 8 12 3 7 8" />
      <line x1="12" y1="3" x2="12" y2="15" />
    </svg>
  );
}

function IconCheck() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="20 6 9 17 4 12" />
    </svg>
  );
}

function IconAlert() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10" />
      <line x1="12" y1="8" x2="12" y2="12" />
      <line x1="12" y1="16" x2="12.01" y2="16" />
    </svg>
  );
}

function IconFile() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
    </svg>
  );
}

function IconDownload() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="7 10 12 15 17 10" />
      <line x1="12" y1="15" x2="12" y2="3" />
    </svg>
  );
}

// ─── Main Component ────────────────────────────────────────────────────────────
export default function BulkAddScorePage() {
  const navigate = useNavigate();
  const fileInputRef = useRef(null);
  const { user } = useAuth();
  const [searchParams] = useSearchParams();
  const isLecturer = user?.role === "lecturer";

  const [courses, setCourses] = useState([]);
  const [terms, setTerms] = useState([]);
  const [dataStatus, setDataStatus] = useState("loading");
  const [dataError, setDataError] = useState("");

  const [stage, setStage] = useState("setup");
  const [isDragging, setIsDragging] = useState(false);
  const [fileName, setFileName] = useState("");
  const [rawRows, setRawRows] = useState([]);
  const [parseError, setParseError] = useState("");

  const [formData, setFormData] = useState({ score_type: "", course_id: "", term_id: "" });

  const [reviewError, setReviewError] = useState("");
  const [isReviewing, setIsReviewing] = useState(false);
  const [rows, setRows] = useState([]);
  const [importError, setImportError] = useState("");
  const [results, setResults] = useState(null);

  useEffect(() => {
    async function loadData() {
      try {
        const [coursesRes, termsRes] = await Promise.all([
          fetch("/api/courses"),
          fetch("/api/terms")
        ]);
        const [coursesData, termsData] = await Promise.all([
          coursesRes.json(),
          termsRes.json()
        ]);
        if (!coursesRes.ok) throw new Error(coursesData.message || "Failed to load courses");
        if (!termsRes.ok) throw new Error(termsData.message || "Failed to load terms");

        // Lecturers may only enter scores for the courses they teach, so limit
        // the picker to those (the server enforces this too).
        let courseList = Array.isArray(coursesData) ? coursesData : [];
        if (isLecturer && user?.lecturer_id) {
          try {
            const meRes = await fetch(`/api/lecturers/${user.lecturer_id}`);
            if (meRes.ok) {
              const me = await meRes.json();
              const allowed = new Set((me.courses ?? []).map((c) => Number(c.course_id)));
              courseList = courseList.filter((c) => allowed.has(Number(c.course_id)));
            }
          } catch {
            /* fall back to the full list; the server still blocks other courses */
          }
        }

        setCourses(courseList);
        setTerms(termsData);

        // Pre-select a course passed via ?course=ID (e.g. from the dashboard).
        const requested = Number(searchParams.get("course"));
        if (requested && courseList.some((c) => Number(c.course_id) === requested)) {
          setFormData((prev) => ({ ...prev, course_id: String(requested) }));
        }

        setDataStatus("success");
      } catch (err) {
        setDataError(err.message);
        setDataStatus("error");
      }
    }
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const validRows = rows.filter((r) => r.isValid);
  const invalidRows = rows.filter((r) => !r.isValid);
  const canReview =
    formData.score_type && formData.course_id && formData.term_id && rawRows.length > 0;
  const selectedScoreType = SCORE_TYPES.find((t) => t.value === formData.score_type);

  function handleChange(e) {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  }

  function processFile(file) {
    if (!file) return;
    setParseError("");
    const ext = file.name.split(".").pop().toLowerCase();
    if (!["xlsx", "xls"].includes(ext)) {
      setParseError("Please upload an Excel file (.xlsx or .xls).");
      return;
    }
    setFileName(file.name);
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const buffer = new Uint8Array(e.target.result);
        const result = parseExcelFile(buffer);
        if (result.error) {
          setParseError(result.error);
          setRawRows([]);
          return;
        }
        if (result.rows.length > 500) {
          setParseError(`This file has ${result.rows.length} rows. Maximum per import is 500.`);
          setRawRows([]);
          return;
        }
        setRawRows(result.rows);
      } catch (err) {
        setParseError(`Could not parse file: ${err.message}`);
        setRawRows([]);
      }
    };
    reader.readAsArrayBuffer(file);
  }

  function handleFileInput(e) {
    processFile(e.target.files[0]);
    e.target.value = "";
  }

  function handleDrop(e) {
    e.preventDefault();
    setIsDragging(false);
    processFile(e.dataTransfer.files[0]);
  }

  function handleDragOver(e) {
    e.preventDefault();
    setIsDragging(true);
  }

  function handleDragLeave(e) {
    if (!e.currentTarget.contains(e.relatedTarget)) setIsDragging(false);
  }

  async function handleReview() {
    setReviewError("");
    setIsReviewing(true);

    const scoreMax = selectedScoreType?.max ?? 100;
    const seenAdmNos = new Set();

    const localRows = rawRows.map((raw, index) => {
      const admission_no = raw.admission_no?.toString().trim() || "";
      const scoreStr = String(raw.score ?? "").trim();
      const scoreNum = Number(scoreStr);
      const errors = [];

      if (!admission_no) {
        errors.push("Admission No is required");
      } else if (seenAdmNos.has(admission_no.toLowerCase())) {
        errors.push(`Duplicate Admission No "${admission_no}" in this file`);
      } else {
        seenAdmNos.add(admission_no.toLowerCase());
      }

      if (scoreStr === "") {
        errors.push("Score is required");
      } else if (!Number.isFinite(scoreNum)) {
        errors.push(`"${scoreStr}" is not a valid number`);
      } else if (scoreNum < 0 || scoreNum > scoreMax) {
        errors.push(`Score ${scoreNum} is out of range (0 – ${scoreMax})`);
      }

      return {
        rowNum: index + 2,
        admission_no,
        scoreNum: Number.isFinite(scoreNum) ? scoreNum : null,
        errors,
        isValid: errors.length === 0,
        student: null,
        hasExistingRecord: false
      };
    });

    const validAdmNos = localRows.filter((r) => r.isValid).map((r) => r.admission_no);

    if (validAdmNos.length === 0) {
      setRows(localRows);
      setStage("preview");
      setIsReviewing(false);
      return;
    }

    try {
      const res = await fetch("/api/performance/check-bulk-score", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          course_id: Number(formData.course_id),
          term_id: Number(formData.term_id),
          admissionNos: validAdmNos
        })
      });

      if (!res.ok) throw new Error("Validation request failed");
      const data = await res.json();
      const checkMap = new Map(data.results.map((r) => [r.admission_no.toLowerCase(), r]));

      const finalRows = localRows.map((row) => {
        if (!row.isValid) return row;
        const check = checkMap.get(row.admission_no.toLowerCase());
        if (!check) return row;

        const newErrors = [];
        let student = null;
        let hasExistingRecord = false;

        if (!check.found) {
          newErrors.push(`Admission No "${row.admission_no}" not found in the database`);
        } else {
          student = check.student;
          hasExistingRecord = check.hasExistingRecord;
          for (const conflict of check.conflicts || []) {
            newErrors.push(conflict);
          }
        }

        return { ...row, errors: newErrors, isValid: newErrors.length === 0, student, hasExistingRecord };
      });

      setRows(finalRows);
      setStage("preview");
    } catch (err) {
      setReviewError(err.message || "Failed to validate students. Please try again.");
    } finally {
      setIsReviewing(false);
    }
  }

  async function handleImport() {
    setImportError("");
    setStage("importing");

    const importRows = validRows.map((r) => ({ admission_no: r.admission_no, score: r.scoreNum }));

    try {
      const res = await fetch("/api/performance/bulk-score", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          score_type: formData.score_type,
          course_id: Number(formData.course_id),
          term_id: Number(formData.term_id),
          rows: importRows
        })
      });

      const data = await res.json();
      if (!res.ok && res.status !== 207) throw new Error(data.message || "Import failed");
      setResults(data);
      setStage("results");
    } catch (err) {
      setImportError(err.message);
      setStage("preview");
    }
  }

  function handleReset() {
    setStage("setup");
    setRawRows([]);
    setRows([]);
    setResults(null);
    setFileName("");
    setParseError("");
    setReviewError("");
    setImportError("");
  }

  const selectedCourse = courses.find((c) => String(c.course_id) === formData.course_id);
  const selectedTerm = terms.find((t) => String(t.term_id) === formData.term_id);

  return (
    <main className="page-shell">
      <header className="page-header">
        <div>
          <p className="eyebrow">Performance</p>
          <h1>Bulk Add Scores</h1>
          <p className="hero-copy">
            Choose a score type, course, and term, then upload an Excel file with admission
            numbers and scores. Existing records are updated; students without a record get one
            created automatically.
          </p>
        </div>
        <div className="header-actions">
          <Link
            className="secondary-button button-tone-amber"
            to={isLecturer ? "/teaching" : "/students"}
          >
            {isLecturer ? "Back to Dashboard" : "Back to Student List"}
          </Link>
        </div>
      </header>

      {dataStatus === "error" && (
        <section className="table-card form-card">
          <p className="status-message error-message form-message">{dataError}</p>
        </section>
      )}

      {dataStatus !== "error" && stage === "setup" && (
        <SetupStage
          isLecturer={isLecturer}
          courses={courses}
          terms={terms}
          dataStatus={dataStatus}
          formData={formData}
          selectedScoreType={selectedScoreType}
          onChange={handleChange}
          isDragging={isDragging}
          fileName={fileName}
          rawRows={rawRows}
          parseError={parseError}
          reviewError={reviewError}
          isReviewing={isReviewing}
          canReview={canReview}
          fileInputRef={fileInputRef}
          onFileInput={handleFileInput}
          onDrop={handleDrop}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onBrowse={() => fileInputRef.current?.click()}
          onDownloadTemplate={downloadTemplate}
          onReview={handleReview}
        />
      )}

      {stage === "preview" && (
        <PreviewStage
          rows={rows}
          validRows={validRows}
          invalidRows={invalidRows}
          fileName={fileName}
          selectedCourse={selectedCourse}
          selectedTerm={selectedTerm}
          selectedScoreType={selectedScoreType}
          importError={importError}
          onImport={handleImport}
          onReset={handleReset}
        />
      )}

      {stage === "importing" && <ImportingStage validCount={validRows.length} />}

      {stage === "results" && (
        <ResultsStage
          results={results}
          selectedScoreType={selectedScoreType}
          onReset={handleReset}
          onNavigate={() => navigate("/students")}
        />
      )}
    </main>
  );
}

// ─── Setup Stage ───────────────────────────────────────────────────────────────
function SetupStage({
  isLecturer, courses, terms, dataStatus, formData, selectedScoreType,
  onChange, isDragging, fileName, rawRows, parseError, reviewError,
  isReviewing, canReview, fileInputRef, onFileInput, onDrop,
  onDragOver, onDragLeave, onBrowse, onDownloadTemplate, onReview
}) {
  return (
    <div className="bulk-preview-shell">
      <section className="table-card form-card">
        <h2 className="bulk-step-heading">Step 1 — Score Settings</h2>

        <div className="form-grid">
          <label className="field field-full">
            <span>Score Type *</span>
            <select
              name="score_type"
              value={formData.score_type}
              onChange={onChange}
              disabled={dataStatus !== "success"}
            >
              <option value="">Select a score type</option>
              {SCORE_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label} ({t.range})
                </option>
              ))}
            </select>
          </label>

          <label className="field">
            <span>Course *</span>
            <select
              name="course_id"
              value={formData.course_id}
              onChange={onChange}
              disabled={dataStatus !== "success"}
            >
              <option value="">Select a course</option>
              {courses.map((c) => (
                <option key={c.course_id} value={c.course_id}>
                  {c.course_code} — {c.course_name}
                </option>
              ))}
            </select>
          </label>

          <label className="field">
            <span>Academic Term *</span>
            <select
              name="term_id"
              value={formData.term_id}
              onChange={onChange}
              disabled={dataStatus !== "success"}
            >
              <option value="">Select a term</option>
              {terms.map((t) => (
                <option key={t.term_id} value={t.term_id}>
                  {t.academic_year} — {t.term_name}
                </option>
              ))}
            </select>
          </label>
        </div>

        {selectedScoreType && (
          <div className="bulk-score-hint">
            Score range for <strong>{selectedScoreType.label}</strong>: {selectedScoreType.range}
          </div>
        )}

        {courses.length === 0 && dataStatus === "success" && (
          <p className="status-message form-message" style={{ marginTop: 12 }}>
            {isLecturer
              ? "You have no courses assigned yet. Ask an admin to assign you courses before importing scores."
              : "No courses found. Add a course before importing scores."}
          </p>
        )}
        {terms.length === 0 && dataStatus === "success" && (
          <p className="status-message form-message" style={{ marginTop: 12 }}>
            No academic terms found. Add a term before importing scores.
          </p>
        )}
      </section>

      <section className="table-card form-card" style={{ marginTop: 0 }}>
        <div className="bulk-upload-header">
          <h2 className="bulk-step-heading" style={{ margin: 0 }}>Step 2 — Upload Score File</h2>
          <button
            type="button"
            className="secondary-button bulk-template-btn"
            onClick={onDownloadTemplate}
            style={{ fontSize: "0.82rem" }}
          >
            <IconDownload /> Download Template
          </button>
        </div>

        <p className="bulk-upload-hint">
          Required columns: <strong>Admission No</strong>, <strong>Score</strong>.
          Students must exist and be enrolled in the selected course and term.
        </p>

        <input
          ref={fileInputRef}
          type="file"
          accept=".xlsx,.xls"
          style={{ display: "none" }}
          onChange={onFileInput}
        />

        <div
          role="button"
          tabIndex={0}
          className={`bulk-drop-zone${isDragging ? " bulk-drop-zone-active" : ""}`}
          onDrop={onDrop}
          onDragOver={onDragOver}
          onDragLeave={onDragLeave}
          onClick={onBrowse}
          onKeyDown={(e) => e.key === "Enter" && onBrowse()}
        >
          <div className="bulk-drop-icon"><IconUpload /></div>
          {fileName && rawRows.length > 0 ? (
            <>
              <p className="bulk-drop-title" style={{ color: "var(--success)" }}>
                <IconFile /> {fileName}
              </p>
              <p className="bulk-drop-subtitle">
                {rawRows.length} row{rawRows.length !== 1 ? "s" : ""} detected — click to replace
              </p>
            </>
          ) : (
            <>
              <p className="bulk-drop-title">Drop your Excel file here</p>
              <p className="bulk-drop-subtitle">or click to browse from your computer</p>
              <span className="bulk-drop-chip">.xlsx &nbsp;·&nbsp; .xls &nbsp;·&nbsp; up to 500 rows</span>
            </>
          )}
        </div>

        {parseError && (
          <p className="status-message error-message form-message bulk-parse-error">{parseError}</p>
        )}
        {reviewError && (
          <p className="status-message error-message form-message">{reviewError}</p>
        )}

        <div className="form-actions" style={{ marginTop: 24 }}>
          <button
            type="button"
            className="hero-button submit-button button-tone-plum"
            onClick={onReview}
            disabled={!canReview || isReviewing}
          >
            {isReviewing
              ? "Validating…"
              : `Review Scores (${rawRows.length} row${rawRows.length !== 1 ? "s" : ""})`}
          </button>
        </div>

        {!canReview && (
          <p className="bulk-cant-review-note">
            {!formData.score_type || !formData.course_id || !formData.term_id
              ? "Fill in all settings above, then upload a file to continue."
              : "Upload a score file to continue."}
          </p>
        )}
      </section>
    </div>
  );
}

// ─── Preview Stage ─────────────────────────────────────────────────────────────
function PreviewStage({
  rows, validRows, invalidRows, fileName,
  selectedCourse, selectedTerm, selectedScoreType,
  importError, onImport, onReset
}) {
  const willUpdate = validRows.filter((r) => r.hasExistingRecord).length;
  const willCreate = validRows.filter((r) => !r.hasExistingRecord).length;

  return (
    <div className="bulk-preview-shell">
      <div className="bulk-file-bar">
        <div className="bulk-file-info">
          <span className="bulk-file-icon"><IconFile /></span>
          <div>
            <div className="bulk-file-name">{fileName}</div>
            <div className="bulk-file-meta">
              {selectedScoreType?.label ?? "Unknown type"} &nbsp;·&nbsp;{" "}
              {selectedCourse
                ? `${selectedCourse.course_code} — ${selectedCourse.course_name}`
                : "Unknown course"}{" "}
              &nbsp;·&nbsp;{" "}
              {selectedTerm
                ? `${selectedTerm.academic_year} ${selectedTerm.term_name}`
                : "Unknown term"}
            </div>
          </div>
        </div>
        <button type="button" className="secondary-button button-tone-amber" onClick={onReset}>
          Change Settings
        </button>
      </div>

      <div className="bulk-summary-bar">
        <div className="bulk-summary-stat">
          <span className="bulk-summary-value">{rows.length}</span>
          <span className="bulk-summary-label">Total Rows</span>
        </div>
        <div className="bulk-summary-stat bulk-summary-stat-success">
          <div className="bulk-summary-value bulk-summary-value-success">{validRows.length}</div>
          <span className="bulk-summary-label">Ready to Save</span>
        </div>
        <div className="bulk-summary-stat">
          <div className="bulk-summary-value" style={{ color: "#4338ca" }}>{willUpdate}</div>
          <span className="bulk-summary-label">Will Update</span>
        </div>
        <div className="bulk-summary-stat">
          <div className="bulk-summary-value" style={{ color: "#059669" }}>{willCreate}</div>
          <span className="bulk-summary-label">Will Create</span>
        </div>
        <div className="bulk-summary-stat bulk-summary-stat-error">
          <div className="bulk-summary-value bulk-summary-value-error">{invalidRows.length}</div>
          <span className="bulk-summary-label">Errors</span>
        </div>
      </div>

      {invalidRows.length > 0 && (
        <div className="bulk-error-notice">
          <IconAlert />
          <span>
            {invalidRows.length} row{invalidRows.length !== 1 ? "s" : ""} have errors and will be
            skipped. Fix the file and re-review, or proceed with valid records only.
          </span>
        </div>
      )}

      {willCreate > 0 && (
        <div className="bulk-create-notice">
          <IconAlert />
          <span>
            {willCreate} new performance record{willCreate !== 1 ? "s" : ""} will be created with{" "}
            <strong>0</strong> for all other score fields. Update those fields individually afterwards.
          </span>
        </div>
      )}

      {importError && (
        <p className="status-message error-message form-message" style={{ marginBottom: 0 }}>
          {importError}
        </p>
      )}

      <section className="table-card" style={{ padding: "20px" }}>
        <div className="bulk-preview-header">
          <h2 style={{ margin: 0, fontSize: "1.1rem" }}>Score Preview</h2>
          <div className="bulk-legend">
            <span className="bulk-legend-item bulk-legend-valid"><IconCheck /> Ready</span>
            <span className="bulk-legend-item bulk-legend-invalid"><IconAlert /> Has errors</span>
          </div>
        </div>

        <div className="table-wrap" style={{ marginTop: "14px" }}>
          <table className="data-table bulk-preview-table">
            <thead>
              <tr>
                <th>Row</th>
                <th>Admission No</th>
                <th>Student</th>
                <th>Score</th>
                <th>Action</th>
                <th>Validation</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.rowNum} className={row.isValid ? "" : "bulk-row-invalid"}>
                  <td data-label="Row" className="table-cell-numeric">{row.rowNum}</td>
                  <td data-label="Admission No" className="table-cell-strong">
                    {row.admission_no || <span className="table-cell-muted">—</span>}
                  </td>
                  <td data-label="Student">
                    {row.student
                      ? `${row.student.first_name} ${row.student.last_name}`
                      : <span className="table-cell-muted">—</span>}
                  </td>
                  <td data-label="Score" className="table-cell-numeric">
                    {row.scoreNum !== null ? row.scoreNum : <span className="table-cell-muted">—</span>}
                  </td>
                  <td data-label="Action">
                    {row.isValid ? (
                      row.hasExistingRecord ? (
                        <span className="bulk-action-badge bulk-action-badge-update">Update</span>
                      ) : (
                        <span className="bulk-action-badge bulk-action-badge-create">Create</span>
                      )
                    ) : (
                      <span className="table-cell-muted">—</span>
                    )}
                  </td>
                  <td data-label="Validation" className="bulk-validation-cell">
                    {row.isValid ? (
                      <span className="bulk-valid-badge"><IconCheck />Ready</span>
                    ) : (
                      <div className="bulk-errors-list">
                        {row.errors.map((err, i) => (
                          <span key={i} className="bulk-error-pill"><IconAlert />{err}</span>
                        ))}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="bulk-preview-actions">
        <button type="button" className="secondary-button button-tone-amber" onClick={onReset}>
          Cancel
        </button>
        <button
          type="button"
          className="hero-button submit-button button-tone-plum"
          style={{ margin: 0 }}
          onClick={onImport}
          disabled={validRows.length === 0}
        >
          Save {validRows.length} Score{validRows.length !== 1 ? "s" : ""}
        </button>
      </div>
    </div>
  );
}

// ─── Importing Stage ───────────────────────────────────────────────────────────
function ImportingStage({ validCount }) {
  return (
    <section className="table-card form-card">
      <div className="bulk-importing-state">
        <div className="bulk-spinner" />
        <p className="bulk-importing-title">Saving scores…</p>
        <p className="bulk-importing-sub">
          Processing {validCount} record{validCount !== 1 ? "s" : ""}. This may take a moment.
        </p>
      </div>
    </section>
  );
}

// ─── Results Stage ─────────────────────────────────────────────────────────────
function ResultsStage({ results, selectedScoreType, onReset, onNavigate }) {
  const { updated = [], inserted = [], failed = [] } = results ?? {};
  const totalSaved = updated.length + inserted.length;
  const allSucceeded = failed.length === 0;
  const allFailed = totalSaved === 0;

  return (
    <div className="bulk-results-shell">
      <section className="table-card form-card">
        <div className="bulk-results-hero bulk-results-hero-three">
          <div className="bulk-results-card bulk-results-card-success">
            <div className="bulk-results-value bulk-results-value-success">{totalSaved}</div>
            <div className="bulk-results-label">Saved Successfully</div>
          </div>
          <div className="bulk-results-card bulk-results-card-update">
            <div className="bulk-results-value bulk-results-value-update">{updated.length}</div>
            <div className="bulk-results-label">Updated</div>
          </div>
          <div className="bulk-results-card bulk-results-card-error">
            <div className="bulk-results-value bulk-results-value-error">{failed.length}</div>
            <div className="bulk-results-label">Failed</div>
          </div>
        </div>

        {allSucceeded && (
          <div className="bulk-all-success-banner">
            <IconCheck />
            All {totalSaved} score{totalSaved !== 1 ? "s" : ""} saved for{" "}
            <strong>{selectedScoreType?.label}</strong>.
          </div>
        )}

        {allFailed && (
          <div className="bulk-all-failed-banner">
            <IconAlert />
            No scores could be saved. Review the errors below and try again.
          </div>
        )}

        {totalSaved > 0 && (
          <div className="bulk-results-section">
            <h2 className="bulk-section-heading">Saved Records ({totalSaved})</h2>
            <div className="bulk-success-list">
              {[
                ...updated.map((r) => ({ ...r, action: "Updated" })),
                ...inserted.map((r) => ({ ...r, action: "Created" }))
              ].map((r) => (
                <div key={r.performance_id} className="bulk-success-item">
                  <span className="bulk-success-icon"><IconCheck /></span>
                  <div>
                    <span className="bulk-success-name">{r.student_name}</span>
                    <span className="bulk-success-meta">
                      &nbsp;·&nbsp; {r.admission_no} &nbsp;·&nbsp; Score: {r.score}{" "}
                      &nbsp;·&nbsp; {r.action}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {failed.length > 0 && (
          <div className="bulk-results-section">
            <h2 className="bulk-section-heading" style={{ color: "var(--danger)" }}>
              Failed Records ({failed.length})
            </h2>
            <div className="bulk-failed-list">
              {failed.map((f, i) => (
                <div key={i} className="bulk-failed-card">
                  <div className="bulk-failed-header">
                    <span className="bulk-failed-name">
                      {f.student_name || f.admission_no || "Unknown"}
                    </span>
                    {f.admission_no && (
                      <span className="table-badge table-badge-subtle">{f.admission_no}</span>
                    )}
                  </div>
                  <p className="bulk-failed-reason"><IconAlert />{f.reason}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="bulk-preview-actions" style={{ marginTop: "28px" }}>
          <button type="button" className="secondary-button button-tone-amber" onClick={onReset}>
            Import Another Batch
          </button>
          <button
            type="button"
            className="hero-button button-tone-plum"
            style={{ margin: 0 }}
            onClick={onNavigate}
          >
            View All Students
          </button>
        </div>
      </section>
    </div>
  );
}
