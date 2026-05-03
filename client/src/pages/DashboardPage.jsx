import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { countHighRiskStudents } from "../utils/highRiskStudents";
import {
  buildDistribution,
  buildMetricCards,
  buildRiskBreakdown,
  formatDecimal,
  formatPercent,
  groupByCourse,
  groupByTerm,
  maxValue
} from "../utils/dashboardAnalytics";

// ── SVG helpers ──────────────────────────────────────────────────────────────

function polarXY(cx, cy, r, angleDeg) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function donutPath(cx, cy, R, r, startDeg, sweepDeg) {
  const clamped = Math.min(sweepDeg, 359.99);
  const endDeg = startDeg + clamped;
  const large = clamped > 180 ? 1 : 0;
  const o0 = polarXY(cx, cy, R, startDeg);
  const o1 = polarXY(cx, cy, R, endDeg);
  const i0 = polarXY(cx, cy, r, startDeg);
  const i1 = polarXY(cx, cy, r, endDeg);
  const f = (n) => n.toFixed(3);
  return [
    `M ${f(i0.x)} ${f(i0.y)}`,
    `L ${f(o0.x)} ${f(o0.y)}`,
    `A ${R} ${R} 0 ${large} 1 ${f(o1.x)} ${f(o1.y)}`,
    `L ${f(i1.x)} ${f(i1.y)}`,
    `A ${r} ${r} 0 ${large} 0 ${f(i0.x)} ${f(i0.y)}`,
    "Z"
  ].join(" ");
}

// ── Icons ────────────────────────────────────────────────────────────────────

const IconGrid = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" />
    <rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" />
  </svg>
);
const IconStar = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
  </svg>
);
const IconCalendar = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="3" y="4" width="18" height="18" rx="2" /><line x1="16" y1="2" x2="16" y2="6" />
    <line x1="8" y1="2" x2="8" y2="6" /><line x1="3" y1="10" x2="21" y2="10" />
  </svg>
);
const IconAlert = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
    <line x1="12" y1="9" x2="12" y2="13" /><line x1="12" y1="17" x2="12.01" y2="17" />
  </svg>
);
const IconClock = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="10" /><polyline points="12 6 12 12 16 14" />
  </svg>
);
const IconShield = () => (
  <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
  </svg>
);
const IconChevronUp = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
    <polyline points="18 15 12 9 6 15" />
  </svg>
);
const IconChevronDown = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
    <polyline points="6 9 12 15 18 9" />
  </svg>
);
const IconArrow = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
    <line x1="5" y1="12" x2="19" y2="12" /><polyline points="12 5 19 12 12 19" />
  </svg>
);

const CARD_CONFIG = [
  { Icon: IconGrid,     color: "#3f86eb", bg: "rgba(63,134,235,0.1)"  },
  { Icon: IconStar,     color: "#6366f1", bg: "rgba(99,102,241,0.1)"  },
  { Icon: IconCalendar, color: "#16a34a", bg: "rgba(22,163,74,0.1)"   },
  { Icon: IconAlert,    color: "#dc2626", bg: "rgba(220,38,38,0.1)"   },
  { Icon: IconClock,    color: "#d97706", bg: "rgba(217,119,6,0.1)"   },
];

const RISK_COLORS = {
  High:        "#dc2626",
  Medium:      "#d97706",
  "Low-Medium":"#16a34a",
  Low:         "#16a34a",
  Unrated:     "#94a3b8",
};

// ── Donut chart ───────────────────────────────────────────────────────────────

function DonutChart({ data, total }) {
  const [hovered, setHovered] = useState(null);
  const CX = 130, CY = 130, R = 100, IR = 58;

  if (!total || data.every((d) => d.count === 0)) {
    return <div className="dash-empty-state">No band data for the selected filters.</div>;
  }

  let cursor = 0;
  const slices = data
    .filter((d) => d.count > 0)
    .map((seg) => {
      const sweep = (seg.count / total) * 360;
      const start = cursor;
      const mid   = start + sweep / 2;
      cursor += sweep;
      const rad = ((mid - 90) * Math.PI) / 180;
      return {
        ...seg,
        path: donutPath(CX, CY, R, IR, start, sweep),
        push: { x: Math.cos(rad) * 9, y: Math.sin(rad) * 9 },
      };
    });

  const active = hovered !== null ? slices[hovered] : null;

  return (
    <div className="donut-layout">
      <div className="donut-svg-wrap">
        <svg viewBox="0 0 260 260" className="donut-svg" aria-label="Performance band chart">
          <circle cx={CX} cy={CY} r={IR + 1} fill="var(--surface-strong)" />
          {slices.map((slice, i) => (
            <path
              key={slice.label}
              d={slice.path}
              fill={slice.color}
              stroke="var(--surface-strong)"
              strokeWidth="2.5"
              style={{
                transform: hovered === i
                  ? `translate(${slice.push.x}px,${slice.push.y}px)`
                  : "none",
                transition: "transform 0.22s cubic-bezier(0.34,1.56,0.64,1)",
                cursor: "pointer",
                opacity: hovered !== null && hovered !== i ? 0.55 : 1,
              }}
              onMouseEnter={() => setHovered(i)}
              onMouseLeave={() => setHovered(null)}
            />
          ))}

          {active ? (
            <>
              <text x={CX} y={CY - 16} textAnchor="middle" className="donut-center-label">
                {active.label}
              </text>
              <text x={CX} y={CY + 10} textAnchor="middle" className="donut-center-num">
                {active.count}
              </text>
              <text x={CX} y={CY + 28} textAnchor="middle" className="donut-center-pct">
                {formatPercent(active.share)}
              </text>
            </>
          ) : (
            <>
              <text x={CX} y={CY + 8} textAnchor="middle" className="donut-center-total">
                {total}
              </text>
              <text x={CX} y={CY + 26} textAnchor="middle" className="donut-center-caption">
                records
              </text>
            </>
          )}
        </svg>
      </div>

      <div className="donut-legend">
        {slices.map((slice, i) => (
          <button
            key={slice.label}
            type="button"
            className={`donut-legend-item${hovered === i ? " donut-legend-item--active" : ""}`}
            onMouseEnter={() => setHovered(i)}
            onMouseLeave={() => setHovered(null)}
          >
            <span className="donut-legend-dot" style={{ background: slice.color }} />
            <span className="donut-legend-body">
              <span className="donut-legend-name">{slice.label}</span>
              <span className="donut-legend-meta">
                {slice.count} records &middot; {formatPercent(slice.share)}
              </span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

// ── Horizontal animated bar chart ─────────────────────────────────────────────

function HBarChart({ data, animated, colorFn }) {
  const [hovered, setHovered] = useState(null);
  const peak = maxValue(data, (d) => d.value);

  if (!data.length) {
    return <div className="dash-empty-state">No data for the current filters.</div>;
  }

  return (
    <div className="hbar-chart">
      {data.map((item, i) => {
        const pct   = peak > 0 ? (item.value / peak) * 100 : 0;
        const color = colorFn ? colorFn(item) : "#3f86eb";
        const isHov = hovered === i;
        return (
          <div
            key={item.key ?? item.label}
            className={`hbar-item${isHov ? " hbar-item--hovered" : ""}`}
            onMouseEnter={() => setHovered(i)}
            onMouseLeave={() => setHovered(null)}
          >
            <div className="hbar-label-row">
              <span className="hbar-label" title={item.label}>
                {item.shortLabel || item.label}
              </span>
              <span className="hbar-value">{formatDecimal(item.value)}</span>
            </div>
            <div className="hbar-track">
              <div
                className="hbar-fill"
                style={{
                  width: animated ? `${pct}%` : "0%",
                  background: color,
                  transition: `width 0.65s cubic-bezier(0.34,1.56,0.64,1) ${i * 75}ms`,
                }}
              />
            </div>
            {isHov && item.meta ? (
              <p className="hbar-tooltip">{item.meta}</p>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

// ── Skeleton loader ───────────────────────────────────────────────────────────

function SkeletonCard() {
  return (
    <div className="dash-skeleton-card" aria-hidden="true">
      <div className="dash-skeleton-icon" />
      <div className="dash-skeleton-line dash-skeleton-line--label" />
      <div className="dash-skeleton-line dash-skeleton-line--number" />
      <div className="dash-skeleton-line dash-skeleton-line--note" />
    </div>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function DashboardPage() {
  const [rows, setRows]               = useState([]);
  const [status, setStatus]           = useState("loading");
  const [error, setError]             = useState("");
  const [selectedYear, setSelectedYear] = useState("");
  const [selectedTerm, setSelectedTerm] = useState("");
  const [chartTab, setChartTab]       = useState("course");
  const [sortKey, setSortKey]         = useState("academicAverage");
  const [sortDir, setSortDir]         = useState("desc");
  const [animated, setAnimated]       = useState(false);

  useEffect(() => {
    async function load() {
      setStatus("loading");
      setError("");
      try {
        const res  = await fetch("/api/performance");
        const data = await res.json();
        if (!res.ok) throw new Error(data.message || "Failed to load analytics");
        setRows(data);
        setStatus("success");
      } catch (err) {
        setStatus("error");
        setError(err.message);
      }
    }
    load();
  }, []);

  useEffect(() => {
    if (status !== "success") return;
    setAnimated(false);
    const id = setTimeout(() => setAnimated(true), 60);
    return () => clearTimeout(id);
  }, [status, selectedYear, selectedTerm]);

  const yearOptions = Array.from(new Set(rows.map((r) => r.academic_year))).sort();
  const termOptions = Array.from(
    new Map(
      rows
        .filter((r) => !selectedYear || r.academic_year === selectedYear)
        .map((r) => [r.term_id, { term_id: r.term_id, term_name: r.term_name }])
    ).values()
  );

  const filteredRows = rows.filter((r) => {
    if (selectedYear && r.academic_year !== selectedYear) return false;
    if (selectedTerm && String(r.term_id) !== selectedTerm) return false;
    return true;
  });

  const metricCards    = buildMetricCards(filteredRows);
  const highRiskCount  = countHighRiskStudents(filteredRows);
  const riskBreakdown  = buildRiskBreakdown(filteredRows);
  const distribution   = buildDistribution(filteredRows);
  const courseMetrics  = groupByCourse(filteredRows).slice(0, 6);
  const termMetrics    = groupByTerm(filteredRows);

  const sortedCourses = [...courseMetrics].sort((a, b) => {
    const diff = a[sortKey] - b[sortKey];
    return sortDir === "desc" ? -diff : diff;
  });

  function toggleSort(key) {
    if (sortKey === key) setSortDir((d) => (d === "desc" ? "asc" : "desc"));
    else { setSortKey(key); setSortDir("desc"); }
  }

  const courseBarData = courseMetrics.map((c) => ({
    key:        c.key,
    label:      c.label,
    shortLabel: c.courseCode || c.label.slice(0, 10),
    value:      c.academicAverage,
    meta:       `${c.count} records · ${formatPercent(c.attendanceAverage)} avg attendance`,
  }));

  const termBarData = termMetrics.slice(-6).map((t) => ({
    key:        t.key,
    label:      t.label,
    shortLabel: `${t.termName} ${t.academicYear}`,
    value:      t.academicAverage,
    meta:       `${t.count} records · ${formatDecimal(t.studyHoursAverage)} study hrs/wk`,
  }));

  const riskBarData = riskBreakdown
    .filter((r) => r.label !== "Unrated")
    .map((r) => ({
      key:        r.label,
      label:      r.label,
      shortLabel: r.label,
      value:      r.share,
      meta:       `${r.count} student${r.count !== 1 ? "s" : ""} · ${formatPercent(r.share)} of records`,
    }));

  const highRiskPct = filteredRows.length
    ? formatPercent((highRiskCount / filteredRows.length) * 100)
    : "-";

  const detailParams = new URLSearchParams();
  if (selectedYear) detailParams.set("year", selectedYear);
  if (selectedTerm) detailParams.set("term", selectedTerm);
  const highRiskPath = detailParams.toString()
    ? `/students/high-risk?${detailParams.toString()}`
    : "/students/high-risk";

  const chartTabTitle = {
    course: "Course Academic Averages",
    term:   "Term-by-Term Trend",
    risk:   "Risk Label Breakdown",
  }[chartTab];

  return (
    <main className="page-shell dash-page">
      {/* ── Header ── */}
      <header className="page-header">
        <div>
          <p className="eyebrow">Analytics</p>
          <h1>Performance Dashboard</h1>
          <p className="hero-copy">
            Real-time insights into academic quality, attendance, risk exposure, and course-level
            outcomes across your entire student population.
          </p>
        </div>
        <div className="header-actions">
          <Link className="secondary-button button-tone-sky" to="/dashboard/report">
            Term Report
          </Link>
          <Link className="secondary-button button-tone-amber" to="/">
            Home
          </Link>
        </div>
      </header>

      {/* ── Error ── */}
      {status === "error" ? (
        <section className="table-card form-card">
          <p className="status-message error-message form-message">{error}</p>
        </section>
      ) : null}

      {/* ── Filter bar ── */}
      {status !== "error" ? (
        <section className="dash-filter-bar">
          <div className="dash-filter-left">
            <span className="dash-filter-count">
              {status === "loading"
                ? "Loading…"
                : `${filteredRows.length} record${filteredRows.length !== 1 ? "s" : ""} shown`}
            </span>
            {(selectedYear || selectedTerm) ? (
              <button
                type="button"
                className="dash-clear-btn"
                onClick={() => { setSelectedYear(""); setSelectedTerm(""); }}
              >
                Clear filters
              </button>
            ) : null}
          </div>
          <div className="dash-filter-controls">
            <label className="dash-filter-field">
              <span>Academic Year</span>
              <select
                value={selectedYear}
                onChange={(e) => { setSelectedYear(e.target.value); setSelectedTerm(""); }}
              >
                <option value="">All years</option>
                {yearOptions.map((y) => <option key={y} value={y}>{y}</option>)}
              </select>
            </label>
            <label className="dash-filter-field">
              <span>Term</span>
              <select
                value={selectedTerm}
                onChange={(e) => setSelectedTerm(e.target.value)}
              >
                <option value="">All terms</option>
                {termOptions.map((t) => (
                  <option key={t.term_id} value={t.term_id}>{t.term_name}</option>
                ))}
              </select>
            </label>
          </div>
        </section>
      ) : null}

      {/* ── KPI cards ── */}
      <section className="dash-kpi-grid" aria-label="Key performance indicators">
        {status === "loading"
          ? Array.from({ length: 5 }).map((_, i) => <SkeletonCard key={i} />)
          : metricCards.map((card, i) => {
              const conf = CARD_CONFIG[i] || CARD_CONFIG[0];
              return (
                <article
                  key={card.label}
                  className="dash-kpi-card"
                  style={{ "--kpi-accent": conf.color, "--kpi-bg": conf.bg }}
                >
                  <div className="dash-kpi-icon" style={{ background: conf.bg, color: conf.color }}>
                    <conf.Icon />
                  </div>
                  <p className="dash-kpi-label">{card.label}</p>
                  <p className="dash-kpi-value">{card.value}</p>
                  <p className="dash-kpi-note">{card.note}</p>
                </article>
              );
            })}
      </section>

      {/* ── Charts row ── */}
      {status === "success" ? (
        <div className="dash-charts-row">
          {/* Donut */}
          <section className="table-card dash-chart-card">
            <div className="dash-card-header">
              <div>
                <h2 className="dash-card-title">Performance Bands</h2>
                <p className="dash-card-sub">Hover a segment to inspect it</p>
              </div>
              <span className="pill">{filteredRows.length} records</span>
            </div>
            <DonutChart data={distribution} total={filteredRows.length} />
          </section>

          {/* Tabbed bar chart */}
          <section className="table-card dash-chart-card">
            <div className="dash-card-header">
              <div>
                <h2 className="dash-card-title">{chartTabTitle}</h2>
                <p className="dash-card-sub">Hover a bar for details</p>
              </div>
              <div className="dash-tabs" role="tablist">
                {[
                  { id: "course", label: "Course" },
                  { id: "term",   label: "Term"   },
                  { id: "risk",   label: "Risk"   },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={chartTab === tab.id}
                    className={`dash-tab${chartTab === tab.id ? " dash-tab--active" : ""}`}
                    onClick={() => setChartTab(tab.id)}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {chartTab === "course" && (
              <HBarChart
                data={courseBarData}
                animated={animated}
                colorFn={() => "#3f86eb"}
              />
            )}
            {chartTab === "term" && (
              <HBarChart
                data={termBarData}
                animated={animated}
                colorFn={() => "#6366f1"}
              />
            )}
            {chartTab === "risk" && (
              <HBarChart
                data={riskBarData}
                animated={animated}
                colorFn={(item) => RISK_COLORS[item.label] ?? "#94a3b8"}
              />
            )}
          </section>
        </div>
      ) : null}

      {/* ── Risk alert panel ── */}
      {status === "success" ? (
        <section className="table-card dash-risk-panel">
          <div className="dash-risk-left">
            <div className="dash-risk-shield">
              <IconShield />
            </div>
            <p className="dash-risk-eyebrow">Students at Risk</p>
            <p className="dash-risk-num">{highRiskCount}</p>
            <p className="dash-risk-sub">
              {highRiskPct} of filtered records flagged as{" "}
              <strong style={{ color: RISK_COLORS.High }}>High risk</strong>
            </p>
            <Link className="secondary-button button-tone-danger dash-risk-cta" to={highRiskPath}>
              View Student Details <IconArrow />
            </Link>
          </div>

          <div className="dash-risk-right">
            <p className="dash-risk-breakdown-title">Risk Breakdown</p>
            {riskBreakdown
              .filter((r) => r.label !== "Unrated")
              .map((r) => (
                <div key={r.label} className="dash-risk-row">
                  <div className="dash-risk-row-meta">
                    <span className="dash-risk-dot" style={{ background: RISK_COLORS[r.label] ?? "#94a3b8" }} />
                    <span className="dash-risk-row-label">{r.label} Risk</span>
                    <span className="dash-risk-row-count">{r.count} students</span>
                    <span className="dash-risk-row-pct">{formatPercent(r.share)}</span>
                  </div>
                  <div className="dash-risk-track">
                    <div
                      className="dash-risk-fill"
                      style={{
                        width: animated ? `${r.share}%` : "0%",
                        background: RISK_COLORS[r.label] ?? "#94a3b8",
                        transition: "width 0.75s cubic-bezier(0.34,1.56,0.64,1)",
                      }}
                    />
                  </div>
                </div>
              ))}
          </div>
        </section>
      ) : null}

      {/* ── Bottom row: Leaderboard + Term table ── */}
      {status === "success" ? (
        <div className="dash-bottom-row">
          {/* Sortable leaderboard */}
          <section className="table-card">
            <div className="dash-card-header">
              <div>
                <h2 className="dash-card-title">Course Leaderboard</h2>
                <p className="dash-card-sub">Click a column to sort</p>
              </div>
            </div>

            <div className="dash-sort-bar">
              {[
                { key: "academicAverage",   label: "Academic Avg"  },
                { key: "attendanceAverage", label: "Attendance"    },
                { key: "count",             label: "Record Count"  },
              ].map((s) => (
                <button
                  key={s.key}
                  type="button"
                  className={`dash-sort-btn${sortKey === s.key ? " dash-sort-btn--active" : ""}`}
                  onClick={() => toggleSort(s.key)}
                >
                  {s.label}
                  {sortKey === s.key
                    ? sortDir === "desc" ? <IconChevronDown /> : <IconChevronUp />
                    : null}
                </button>
              ))}
            </div>

            {sortedCourses.length === 0 ? (
              <p className="status-message form-message">No course data for current filters.</p>
            ) : (
              <div className="dash-leaderboard">
                {sortedCourses.map((course, i) => {
                  const peak = maxValue(sortedCourses, (c) => c[sortKey]);
                  const pct  = peak > 0 ? (course[sortKey] / peak) * 100 : 0;
                  const displayVal =
                    sortKey === "academicAverage"
                      ? formatDecimal(course.academicAverage)
                      : sortKey === "attendanceAverage"
                      ? formatPercent(course.attendanceAverage)
                      : course.count;
                  return (
                    <div key={course.key} className="dash-leader-item">
                      <div className="dash-leader-top">
                        <span className="dash-leader-rank">#{i + 1}</span>
                        <span className="dash-leader-name" title={course.label}>
                          <strong>{course.courseCode}</strong>
                          <span className="dash-leader-course-name">{course.courseName}</span>
                        </span>
                        <span className="dash-leader-val">{displayVal}</span>
                      </div>
                      <div className="hbar-track">
                        <div
                          className="hbar-fill"
                          style={{
                            width: animated ? `${pct}%` : "0%",
                            transition: `width 0.65s cubic-bezier(0.34,1.56,0.64,1) ${i * 70}ms`,
                          }}
                        />
                      </div>
                      <p className="dash-leader-meta">
                        {course.count} records &middot; {formatPercent(course.attendanceAverage)} attendance
                        {course.highRiskCount > 0 ? ` · ${course.highRiskCount} high-risk` : ""}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Term trends table */}
          <section className="table-card">
            <div className="dash-card-header">
              <div>
                <h2 className="dash-card-title">Term Trends</h2>
                <p className="dash-card-sub">Academic and attendance per term</p>
              </div>
              <span className="pill">
                {termMetrics.length} term{termMetrics.length !== 1 ? "s" : ""}
              </span>
            </div>

            {termMetrics.length === 0 ? (
              <p className="status-message form-message">No term data for current filters.</p>
            ) : (
              <div className="table-wrap">
                <table className="data-table dash-term-table">
                  <thead>
                    <tr>
                      <th>Term</th>
                      <th>Rec.</th>
                      <th>Academic</th>
                      <th>Attendance</th>
                      <th>Study&nbsp;Hrs</th>
                    </tr>
                  </thead>
                  <tbody>
                    {termMetrics.map((term) => (
                      <tr key={term.key}>
                        <td className="table-cell-strong" data-label="Term">{term.label}</td>
                        <td className="table-cell-numeric" data-label="Records">{term.count}</td>
                        <td data-label="Academic">
                          <div className="dash-table-metric">
                            <span>{formatDecimal(term.academicAverage)}</span>
                            <div className="dash-mini-track">
                              <div
                                className="dash-mini-fill"
                                style={{
                                  width: animated ? `${term.academicAverage}%` : "0%",
                                  background: "#3f86eb",
                                  transition: "width 0.6s ease",
                                }}
                              />
                            </div>
                          </div>
                        </td>
                        <td data-label="Attendance">
                          <div className="dash-table-metric">
                            <span>{formatPercent(term.attendanceAverage)}</span>
                            <div className="dash-mini-track">
                              <div
                                className="dash-mini-fill"
                                style={{
                                  width: animated ? `${term.attendanceAverage}%` : "0%",
                                  background: "#16a34a",
                                  transition: "width 0.6s ease",
                                }}
                              />
                            </div>
                          </div>
                        </td>
                        <td className="table-cell-numeric" data-label="Study Hrs">
                          {formatDecimal(term.studyHoursAverage)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      ) : null}
    </main>
  );
}
