import { useState, useRef } from "react";
import { Link, useNavigate } from "react-router-dom";
import * as XLSX from "xlsx";

// ─── Column name aliases accepted from the uploaded file ─────────────────────
const COLUMN_MAP = {
  "Admission No": "admission_no",
  "Admission Number": "admission_no",
  "AdmissionNo": "admission_no",
  "admission_no": "admission_no",
  "First Name": "first_name",
  "FirstName": "first_name",
  "first_name": "first_name",
  "Last Name": "last_name",
  "LastName": "last_name",
  "last_name": "last_name",
  "Gender": "gender",
  "gender": "gender",
  "Date of Birth": "date_of_birth",
  "DOB": "date_of_birth",
  "DateOfBirth": "date_of_birth",
  "date_of_birth": "date_of_birth",
  "Grade Level": "grade_level",
  "Grade": "grade_level",
  "GradeLevel": "grade_level",
  "grade_level": "grade_level",
  "Section": "section",
  "section": "section",
  "Email": "email",
  "E-mail": "email",
  "email": "email",
  "Status": "status",
  "status": "status"
};

const VALID_GENDERS = new Set(["Male", "Female", "Other"]);
const VALID_STATUSES = new Set(["Active", "Inactive", "Graduated"]);
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// ─── Validation ───────────────────────────────────────────────────────────────
function validateRow(rawData, rowIndex, seenAdmNos) {
  const errors = [];

  const admission_no = rawData.admission_no?.toString().trim() || "";
  const first_name = rawData.first_name?.toString().trim() || "";
  const last_name = rawData.last_name?.toString().trim() || "";
  const grade_level = rawData.grade_level?.toString().trim() || "";
  const gender = rawData.gender?.toString().trim() || "";
  const section = rawData.section?.toString().trim() || "";
  const email = rawData.email?.toString().trim() || "";
  const statusRaw = rawData.status?.toString().trim() || "";
  const status = statusRaw || "Active";

  if (email && !EMAIL_PATTERN.test(email)) {
    errors.push(`Email "${email}" is not a valid email address`);
  }

  if (!admission_no) errors.push("Admission No is required");
  else if (admission_no.length > 30) errors.push("Admission No exceeds 30 characters");

  if (!first_name) errors.push("First Name is required");
  if (!last_name) errors.push("Last Name is required");
  if (!grade_level) errors.push("Grade Level is required");

  if (gender && !VALID_GENDERS.has(gender)) {
    errors.push(`Gender must be Male, Female, or Other — got "${gender}"`);
  }

  if (statusRaw && !VALID_STATUSES.has(statusRaw)) {
    errors.push(`Status must be Active, Inactive, or Graduated — got "${statusRaw}"`);
  }

  let date_of_birth = null;
  if (rawData.date_of_birth) {
    const raw = rawData.date_of_birth;
    if (raw instanceof Date) {
      const y = raw.getFullYear();
      const m = String(raw.getMonth() + 1).padStart(2, "0");
      const d = String(raw.getDate()).padStart(2, "0");
      date_of_birth = `${y}-${m}-${d}`;
    } else {
      const str = raw.toString().trim();
      if (str) {
        const parsed = new Date(str);
        if (!isNaN(parsed)) {
          const y = parsed.getFullYear();
          const m = String(parsed.getMonth() + 1).padStart(2, "0");
          const d = String(parsed.getDate()).padStart(2, "0");
          date_of_birth = `${y}-${m}-${d}`;
        } else {
          errors.push(`Date of Birth "${str}" is not a valid date — use YYYY-MM-DD`);
        }
      }
    }
  }

  if (admission_no) {
    const key = admission_no.toLowerCase();
    if (seenAdmNos.has(key)) {
      errors.push(`Duplicate Admission No "${admission_no}" within this file`);
    } else {
      seenAdmNos.add(key);
    }
  }

  return {
    rowNum: rowIndex + 2,
    data: {
      admission_no,
      first_name,
      last_name,
      gender: gender || null,
      date_of_birth,
      grade_level,
      section: section || null,
      email: email || null,
      status
    },
    errors,
    isValid: errors.length === 0
  };
}

// ─── Excel parsing ────────────────────────────────────────────────────────────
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
  const rawRows = XLSX.utils.sheet_to_json(sheet, { defval: "", raw: false, dateNF: "YYYY-MM-DD" });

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

// ─── Template download ────────────────────────────────────────────────────────
function downloadTemplate() {
  const headers = [
    "Admission No",
    "First Name",
    "Last Name",
    "Gender",
    "Date of Birth",
    "Grade Level",
    "Section",
    "Email",
    "Status"
  ];

  const examples = [
    ["ADM001", "John", "Perera", "Male", "2005-03-15", "Grade 10", "A", "john.perera@example.com", "Active"],
    ["ADM002", "Sarah", "Fernando", "Female", "2006-07-22", "Grade 11", "B", "sarah.fernando@example.com", "Active"],
    ["ADM003", "Michael", "Silva", "Male", "2005-11-08", "Grade 10", "A", "", "Active"]
  ];

  const ws = XLSX.utils.aoa_to_sheet([headers, ...examples]);
  ws["!cols"] = [
    { wch: 16 },
    { wch: 16 },
    { wch: 16 },
    { wch: 10 },
    { wch: 15 },
    { wch: 14 },
    { wch: 10 },
    { wch: 28 },
    { wch: 12 }
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Students");
  XLSX.writeFile(wb, "student_import_template.xlsx");
}

// ─── SVG Icons ────────────────────────────────────────────────────────────────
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

// ─── Main component ───────────────────────────────────────────────────────────
export default function BulkAddStudentPage() {
  const navigate = useNavigate();
  const fileInputRef = useRef(null);

  const [stage, setStage] = useState("upload"); // upload | preview | importing | results
  const [isDragging, setIsDragging] = useState(false);
  const [fileName, setFileName] = useState("");
  const [parseError, setParseError] = useState("");
  const [rows, setRows] = useState([]);
  const [results, setResults] = useState(null);
  const [importError, setImportError] = useState("");

  const validRows = rows.filter((r) => r.isValid);
  const invalidRows = rows.filter((r) => !r.isValid);

  // ── File handling ──────────────────────────────────────────────────────────
  function processFile(file) {
    if (!file) return;
    setParseError("");

    const ext = file.name.split(".").pop().toLowerCase();
    if (!["xlsx", "xls"].includes(ext)) {
      setParseError("Please upload an Excel file (.xlsx or .xls). CSV is not supported.");
      return;
    }

    setFileName(file.name);

    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const buffer = new Uint8Array(e.target.result);
        const result = parseExcelFile(buffer);

        if (result.error) {
          setParseError(result.error);
          return;
        }

        if (result.rows.length > 500) {
          setParseError(
            `This file has ${result.rows.length} rows. The maximum per import is 500 students. Please split the file and re-upload.`
          );
          return;
        }

        const seenAdmNos = new Set();
        const validated = result.rows.map((raw, i) => validateRow(raw, i, seenAdmNos));

        const allAdmNos = validated
          .filter((r) => r.data.admission_no)
          .map((r) => r.data.admission_no);

        if (allAdmNos.length > 0) {
          try {
            const checkRes = await fetch("/api/students/check-admission-nos", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ admissionNos: allAdmNos })
            });
            const checkData = await checkRes.json();
            const existingSet = new Set(
              (checkData.existing || []).map((n) => n.toLowerCase())
            );

            for (const row of validated) {
              if (
                row.data.admission_no &&
                existingSet.has(row.data.admission_no.toLowerCase())
              ) {
                row.errors.push(
                  `Admission No "${row.data.admission_no}" already exists in the database`
                );
                row.isValid = false;
              }
            }
          } catch {
            // If the check fails, proceed — the server will catch duplicates at insert time.
          }
        }

        setRows(validated);
        setStage("preview");
      } catch (err) {
        setParseError(`Could not parse file: ${err.message}`);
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

  // ── Import ─────────────────────────────────────────────────────────────────
  async function handleImport() {
    setImportError("");
    setStage("importing");

    try {
      const response = await fetch("/api/students/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ students: validRows.map((r) => r.data) })
      });

      const data = await response.json();

      if (!response.ok && response.status !== 207) {
        throw new Error(data.message || "Import failed");
      }

      setResults(data);
      setStage("results");
    } catch (err) {
      setImportError(err.message);
      setStage("preview");
    }
  }

  function handleReset() {
    setStage("upload");
    setRows([]);
    setResults(null);
    setFileName("");
    setParseError("");
    setImportError("");
  }

  // ── Stages ─────────────────────────────────────────────────────────────────
  return (
    <main className="page-shell">
      <header className="page-header">
        <div>
          <p className="eyebrow">Student Database</p>
          <h1>Bulk Import Students</h1>
          <p className="hero-copy">
            Upload an Excel spreadsheet to register multiple students at once. Each row is
            validated before saving — errors are reported individually.
          </p>
        </div>
        <div className="header-actions">
          <Link className="secondary-button button-tone-amber" to="/students/new">
            Add Single Student
          </Link>
          <Link className="secondary-button button-tone-amber" to="/students">
            Back to Student List
          </Link>
        </div>
      </header>

      {stage === "upload" && (
        <UploadStage
          isDragging={isDragging}
          parseError={parseError}
          fileInputRef={fileInputRef}
          onFileInput={handleFileInput}
          onDrop={handleDrop}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onBrowse={() => fileInputRef.current?.click()}
          onDownloadTemplate={downloadTemplate}
        />
      )}

      {stage === "preview" && (
        <PreviewStage
          rows={rows}
          validRows={validRows}
          invalidRows={invalidRows}
          fileName={fileName}
          importError={importError}
          onImport={handleImport}
          onReset={handleReset}
        />
      )}

      {stage === "importing" && <ImportingStage validCount={validRows.length} />}

      {stage === "results" && (
        <ResultsStage
          results={results}
          onReset={handleReset}
          onNavigate={() => navigate("/students")}
        />
      )}
    </main>
  );
}

// ─── Upload Stage ─────────────────────────────────────────────────────────────
function UploadStage({
  isDragging,
  parseError,
  fileInputRef,
  onFileInput,
  onDrop,
  onDragOver,
  onDragLeave,
  onBrowse,
  onDownloadTemplate
}) {
  return (
    <section className="table-card form-card">
      <div className="bulk-steps">
        <div className="bulk-step">
          <div className="bulk-step-header">
            <span className="bulk-step-num">1</span>
            <span className="bulk-step-title">Download Template</span>
          </div>
          <p className="bulk-step-desc">
            Get the Excel template with all required columns and example rows already filled in.
          </p>
          <button
            type="button"
            className="secondary-button bulk-template-btn"
            onClick={onDownloadTemplate}
          >
            <IconDownload />
            Download Template
          </button>
        </div>

        <div className="bulk-step">
          <div className="bulk-step-header">
            <span className="bulk-step-num">2</span>
            <span className="bulk-step-title">Fill in Your Data</span>
          </div>
          <p className="bulk-step-desc">
            Required columns: <strong>Admission No</strong>, <strong>First Name</strong>,{" "}
            <strong>Last Name</strong>, <strong>Grade Level</strong>. Optional: Gender, Date of
            Birth, Section, Email, Status.
          </p>
        </div>

        <div className="bulk-step">
          <div className="bulk-step-header">
            <span className="bulk-step-num">3</span>
            <span className="bulk-step-title">Upload &amp; Review</span>
          </div>
          <p className="bulk-step-desc">
            Upload the file below. Each row is validated instantly. You confirm before any data is
            saved — errors are shown per row.
          </p>
        </div>
      </div>

      <div className="bulk-divider" />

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
        <div className="bulk-drop-icon">
          <IconUpload />
        </div>
        <p className="bulk-drop-title">Drop your Excel file here</p>
        <p className="bulk-drop-subtitle">or click to browse from your computer</p>
        <span className="bulk-drop-chip">.xlsx &nbsp;·&nbsp; .xls &nbsp;·&nbsp; up to 500 rows</span>
      </div>

      {parseError && (
        <p className="status-message error-message form-message bulk-parse-error">{parseError}</p>
      )}
    </section>
  );
}

// ─── Preview Stage ────────────────────────────────────────────────────────────
function PreviewStage({ rows, validRows, invalidRows, fileName, importError, onImport, onReset }) {
  return (
    <div className="bulk-preview-shell">
      <div className="bulk-file-bar">
        <div className="bulk-file-info">
          <span className="bulk-file-icon">
            <IconFile />
          </span>
          <div>
            <div className="bulk-file-name">{fileName}</div>
            <div className="bulk-file-meta">{rows.length} rows detected</div>
          </div>
        </div>
        <button type="button" className="secondary-button button-tone-amber" onClick={onReset}>
          Replace File
        </button>
      </div>

      <div className="bulk-summary-bar">
        <div className="bulk-summary-stat">
          <span className="bulk-summary-value">{rows.length}</span>
          <span className="bulk-summary-label">Total Rows</span>
        </div>
        <div className="bulk-summary-stat bulk-summary-stat-success">
          <div className="bulk-summary-value bulk-summary-value-success">{validRows.length}</div>
          <span className="bulk-summary-label">Ready to Import</span>
        </div>
        <div className="bulk-summary-stat bulk-summary-stat-error">
          <div className="bulk-summary-value bulk-summary-value-error">{invalidRows.length}</div>
          <span className="bulk-summary-label">Rows with Errors</span>
        </div>
      </div>

      {invalidRows.length > 0 && (
        <div className="bulk-error-notice">
          <IconAlert />
          <span>
            {invalidRows.length} row{invalidRows.length !== 1 ? "s" : ""} have validation errors
            and will be skipped. Fix the file and re-upload to include them, or proceed to import
            only the valid records.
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
          <h2 style={{ margin: 0, fontSize: "1.1rem" }}>Row Preview</h2>
          <div className="bulk-legend">
            <span className="bulk-legend-item bulk-legend-valid">
              <IconCheck /> Valid
            </span>
            <span className="bulk-legend-item bulk-legend-invalid">
              <IconAlert /> Has errors
            </span>
          </div>
        </div>

        <div className="table-wrap" style={{ marginTop: "14px" }}>
          <table className="data-table bulk-preview-table">
            <thead>
              <tr>
                <th>Row</th>
                <th>Admission No</th>
                <th>First Name</th>
                <th>Last Name</th>
                <th>Gender</th>
                <th>Date of Birth</th>
                <th>Grade Level</th>
                <th>Section</th>
                <th>Email</th>
                <th>Status</th>
                <th>Validation</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.rowNum} className={row.isValid ? "" : "bulk-row-invalid"}>
                  <td data-label="Row" className="table-cell-numeric">
                    {row.rowNum}
                  </td>
                  <td data-label="Admission No" className="table-cell-strong">
                    {row.data.admission_no || <span className="table-cell-muted">—</span>}
                  </td>
                  <td data-label="First Name">
                    {row.data.first_name || <span className="table-cell-muted">—</span>}
                  </td>
                  <td data-label="Last Name">
                    {row.data.last_name || <span className="table-cell-muted">—</span>}
                  </td>
                  <td data-label="Gender">
                    {row.data.gender || <span className="table-cell-muted">—</span>}
                  </td>
                  <td data-label="Date of Birth" className="table-cell-numeric">
                    {row.data.date_of_birth || <span className="table-cell-muted">—</span>}
                  </td>
                  <td data-label="Grade Level">
                    {row.data.grade_level || <span className="table-cell-muted">—</span>}
                  </td>
                  <td data-label="Section">
                    {row.data.section || <span className="table-cell-muted">—</span>}
                  </td>
                  <td data-label="Email">
                    {row.data.email || <span className="table-cell-muted">—</span>}
                  </td>
                  <td data-label="Status">
                    <span
                      className={`status-badge ${
                        row.data.status === "Active"
                          ? "status-badge-active"
                          : row.data.status === "Graduated"
                            ? "status-badge-graduated"
                            : "status-badge-inactive"
                      }`}
                    >
                      {row.data.status}
                    </span>
                  </td>
                  <td data-label="Validation" className="bulk-validation-cell">
                    {row.isValid ? (
                      <span className="bulk-valid-badge">
                        <IconCheck />
                        Ready
                      </span>
                    ) : (
                      <div className="bulk-errors-list">
                        {row.errors.map((err, i) => (
                          <span key={i} className="bulk-error-pill">
                            <IconAlert />
                            {err}
                          </span>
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
          className="hero-button submit-button button-tone-mint"
          style={{ margin: 0 }}
          onClick={onImport}
          disabled={validRows.length === 0}
        >
          Import {validRows.length} Student{validRows.length !== 1 ? "s" : ""}
        </button>
      </div>
    </div>
  );
}

// ─── Importing Stage ──────────────────────────────────────────────────────────
function ImportingStage({ validCount }) {
  return (
    <section className="table-card form-card">
      <div className="bulk-importing-state">
        <div className="bulk-spinner" />
        <p className="bulk-importing-title">Importing students…</p>
        <p className="bulk-importing-sub">
          Adding {validCount} student{validCount !== 1 ? "s" : ""} to the database. This may take a
          moment.
        </p>
      </div>
    </section>
  );
}

// ─── Results Stage ────────────────────────────────────────────────────────────
function ResultsStage({ results, onReset, onNavigate }) {
  const { inserted = [], failed = [] } = results ?? {};
  const allSucceeded = failed.length === 0;
  const allFailed = inserted.length === 0;

  return (
    <div className="bulk-results-shell">
      <section className="table-card form-card">
        <div className="bulk-results-hero">
          <div className="bulk-results-card bulk-results-card-success">
            <div className="bulk-results-value bulk-results-value-success">
              {inserted.length}
            </div>
            <div className="bulk-results-label">Added Successfully</div>
          </div>
          <div className="bulk-results-card bulk-results-card-error">
            <div className="bulk-results-value bulk-results-value-error">{failed.length}</div>
            <div className="bulk-results-label">Failed to Import</div>
          </div>
        </div>

        {allSucceeded && (
          <div className="bulk-all-success-banner">
            <IconCheck />
            All {inserted.length} student{inserted.length !== 1 ? "s" : ""} were added successfully.
          </div>
        )}

        {allFailed && (
          <div className="bulk-all-failed-banner">
            <IconAlert />
            No students could be imported. Review the errors below and fix the file.
          </div>
        )}

        {inserted.length > 0 && (
          <div className="bulk-results-section">
            <h2 className="bulk-section-heading">
              Successfully Added ({inserted.length})
            </h2>
            <div className="bulk-success-list">
              {inserted.map(({ student }) => (
                <div key={student.student_id} className="bulk-success-item">
                  <span className="bulk-success-icon">
                    <IconCheck />
                  </span>
                  <div>
                    <span className="bulk-success-name">
                      {student.first_name} {student.last_name}
                    </span>
                    <span className="bulk-success-meta">
                      &nbsp;·&nbsp; {student.admission_no} &nbsp;·&nbsp; {student.grade_level}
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
                      {f.first_name || "—"} {f.last_name || "—"}
                    </span>
                    {f.admission_no && (
                      <span className="table-badge table-badge-subtle">{f.admission_no}</span>
                    )}
                  </div>
                  <p className="bulk-failed-reason">
                    <IconAlert />
                    {f.reason}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="bulk-preview-actions" style={{ marginTop: "28px" }}>
          <button
            type="button"
            className="secondary-button button-tone-amber"
            onClick={onReset}
          >
            Import Another File
          </button>
          <button
            type="button"
            className="hero-button button-tone-mint"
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
