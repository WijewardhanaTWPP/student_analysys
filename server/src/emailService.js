const nodemailer = require("nodemailer");
const pool = require("./db");

const COOLDOWN_HOURS = Number(process.env.ALERT_COOLDOWN_HOURS) || 24;

let cachedTransporter = null;
let cachedTransporterKey = null;

function getTransporterConfigKey() {
  return [
    process.env.SMTP_HOST,
    process.env.SMTP_PORT,
    process.env.SMTP_USER,
    process.env.SMTP_PASS
  ].join("|");
}

function getTransporter() {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS } = process.env;

  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS) {
    return null;
  }

  const key = getTransporterConfigKey();
  if (cachedTransporter && cachedTransporterKey === key) {
    return cachedTransporter;
  }

  const port = Number(SMTP_PORT) || 587;
  cachedTransporter = nodemailer.createTransport({
    host: SMTP_HOST,
    port,
    secure: port === 465,
    auth: {
      user: SMTP_USER,
      pass: SMTP_PASS
    }
  });
  cachedTransporterKey = key;

  return cachedTransporter;
}

function getFromAddress() {
  const name = process.env.SMTP_FROM_NAME || "Student Performance System";
  const address = process.env.SMTP_FROM || process.env.SMTP_USER;
  return address ? `"${name}" <${address}>` : null;
}

function isValidEmail(value) {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);
}

function formatScore(value) {
  if (value === null || value === undefined || value === "") return "-";
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed.toFixed(2) : "-";
}

function buildHighRiskEmail(student, highRiskCourses) {
  const fullName = `${student.first_name ?? ""} ${student.last_name ?? ""}`.trim() || "Student";
  const courseCount = highRiskCourses.length;
  const subject = `Academic Alert: ${courseCount} subject${courseCount === 1 ? "" : "s"} flagged as High risk`;

  const rowsHtml = highRiskCourses
    .map((course) => {
      const courseLabel = `${course.course_code || ""} - ${course.course_name || ""}`.trim();
      const termLabel = `${course.academic_year || ""} ${course.term_name || ""}`.trim();
      return `
        <tr>
          <td style="padding:10px 14px;border-bottom:1px solid #e5e7eb;font-weight:600;color:#1f2937;">${courseLabel || "Unnamed course"}</td>
          <td style="padding:10px 14px;border-bottom:1px solid #e5e7eb;color:#4b5563;">${termLabel || "-"}</td>
          <td style="padding:10px 14px;border-bottom:1px solid #e5e7eb;color:#b91c1c;font-weight:600;">${formatScore(course.predicted_final_score)}</td>
        </tr>`;
    })
    .join("");

  const rowsText = highRiskCourses
    .map((course) => {
      const courseLabel = `${course.course_code || ""} - ${course.course_name || ""}`.trim();
      const termLabel = `${course.academic_year || ""} ${course.term_name || ""}`.trim();
      return `  - ${courseLabel || "Unnamed course"} (${termLabel || "-"}) — predicted ${formatScore(course.predicted_final_score)}`;
    })
    .join("\n");

  const html = `
    <div style="font-family:Arial,Helvetica,sans-serif;max-width:600px;margin:0 auto;color:#1f2937;">
      <h2 style="color:#b91c1c;margin-bottom:8px;">Academic Risk Alert</h2>
      <p>Hi ${fullName},</p>
      <p>
        Based on your latest performance data, our system has flagged
        <strong>${courseCount} subject${courseCount === 1 ? "" : "s"}</strong> as
        <strong style="color:#b91c1c;">High risk</strong> for the upcoming final assessment.
      </p>
      <table style="width:100%;border-collapse:collapse;margin:18px 0;">
        <thead>
          <tr style="background:#f3f4f6;text-align:left;">
            <th style="padding:10px 14px;border-bottom:2px solid #d1d5db;">Subject</th>
            <th style="padding:10px 14px;border-bottom:2px solid #d1d5db;">Term</th>
            <th style="padding:10px 14px;border-bottom:2px solid #d1d5db;">Predicted Score</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
      <p>
        We strongly encourage you to reach out to your subject teachers, review your recent
        assessments, and put aside additional study time over the next two weeks.
      </p>
      <p style="color:#6b7280;font-size:12px;margin-top:24px;">
        This is an automated message from the Student Performance System.
      </p>
    </div>
  `;

  const text = [
    `Hi ${fullName},`,
    "",
    `Our system has flagged ${courseCount} subject${courseCount === 1 ? "" : "s"} as High risk based on your latest performance data:`,
    "",
    rowsText,
    "",
    "Please reach out to your subject teachers and prioritise additional revision over the next two weeks.",
    "",
    "— Student Performance System"
  ].join("\n");

  return { subject, html, text };
}

async function getLastAlertSentAt(studentId) {
  const [rows] = await pool.execute(
    `SELECT sent_at FROM email_alerts
     WHERE student_id = ? AND status = 'sent'
     ORDER BY sent_at DESC LIMIT 1`,
    [studentId]
  );
  return rows[0]?.sent_at ?? null;
}

function isWithinCooldown(lastSentAt) {
  if (!lastSentAt) return false;
  const lastMs = new Date(lastSentAt).getTime();
  if (!Number.isFinite(lastMs)) return false;
  const ageHours = (Date.now() - lastMs) / (1000 * 60 * 60);
  return ageHours < COOLDOWN_HOURS;
}

async function logAlert({ studentId, performanceId, recipientEmail, subject, courses, status, errorMessage }) {
  try {
    await pool.execute(
      `INSERT INTO email_alerts
         (student_id, performance_id, recipient_email, subject_line, high_risk_courses, status, error_message)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        studentId,
        performanceId ?? null,
        recipientEmail,
        subject,
        JSON.stringify(courses),
        status,
        errorMessage ?? null
      ]
    );
  } catch (_logError) {
    // Logging failure should not break the caller.
  }
}

async function sendHighRiskAlert({ student, highRiskCourses, performanceId = null, force = false }) {
  if (!student || !isValidEmail(student.email)) {
    return { ok: false, skipped: true, reason: "missing_email" };
  }

  if (!highRiskCourses || highRiskCourses.length === 0) {
    return { ok: false, skipped: true, reason: "no_high_risk_courses" };
  }

  if (!force) {
    const lastSentAt = await getLastAlertSentAt(student.student_id);
    if (isWithinCooldown(lastSentAt)) {
      return { ok: false, skipped: true, reason: "cooldown", lastSentAt };
    }
  }

  const transporter = getTransporter();
  const from = getFromAddress();

  if (!transporter || !from) {
    await logAlert({
      studentId: student.student_id,
      performanceId,
      recipientEmail: student.email,
      subject: "(not sent)",
      courses: highRiskCourses,
      status: "failed",
      errorMessage: "SMTP is not configured on the server"
    });
    return { ok: false, skipped: false, reason: "smtp_not_configured" };
  }

  const { subject, html, text } = buildHighRiskEmail(student, highRiskCourses);

  try {
    await transporter.sendMail({
      from,
      to: student.email,
      subject,
      html,
      text
    });
    await logAlert({
      studentId: student.student_id,
      performanceId,
      recipientEmail: student.email,
      subject,
      courses: highRiskCourses,
      status: "sent"
    });
    return { ok: true, recipient: student.email };
  } catch (error) {
    await logAlert({
      studentId: student.student_id,
      performanceId,
      recipientEmail: student.email,
      subject,
      courses: highRiskCourses,
      status: "failed",
      errorMessage: error.message
    });
    return { ok: false, skipped: false, reason: "send_failed", error: error.message };
  }
}

async function fetchHighRiskCoursesForStudent(studentId) {
  const [rows] = await pool.execute(
    `SELECT
        p.performance_id,
        e.course_id,
        e.term_id,
        c.course_code,
        c.course_name,
        t.academic_year,
        t.term_name,
        pr.predicted_final_score,
        pr.predicted_risk_label,
        pr.risk_probability
     FROM student_course_performance p
     INNER JOIN enrollments e ON p.enrollment_id = e.enrollment_id
     INNER JOIN courses c ON e.course_id = c.course_id
     INNER JOIN academic_terms t ON e.term_id = t.term_id
     INNER JOIN predictions pr ON pr.performance_id = p.performance_id
     WHERE e.student_id = ? AND pr.predicted_risk_label = 'High'
     ORDER BY p.performance_id DESC`,
    [studentId]
  );
  return rows;
}

async function fetchStudentById(studentId) {
  const [rows] = await pool.execute(
    "SELECT * FROM students WHERE student_id = ?",
    [studentId]
  );
  return rows[0] ?? null;
}

module.exports = {
  isValidEmail,
  sendHighRiskAlert,
  fetchHighRiskCoursesForStudent,
  fetchStudentById,
  getLastAlertSentAt,
  COOLDOWN_HOURS
};
