/**
 * Create or update a login account.
 *
 * Usage examples (run from the server/ folder):
 *
 *   # Create an admin (auto-creates the staff profile row if needed)
 *   node scripts/createUser.js --role admin --email teacher@school.edu \
 *        --password "Strong@123" --first Jane --last Doe \
 *        --employee-no EMP-1001 --department "Mathematics"
 *
 *   # Create a student login linked to an existing student record
 *   node scripts/createUser.js --role student --email s.kumar@school.edu \
 *        --password "Strong@123" --student-id 1
 *
 *   # List existing accounts
 *   node scripts/createUser.js --list
 *
 * Running an email that already exists updates its password and links
 * (handy for resetting a forgotten password).
 */

require("dotenv").config();
const pool = require("../src/db");
const { hashPassword } = require("../src/auth");

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token.startsWith("--")) {
      const key = token.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith("--")) {
        args[key] = true; // boolean flag
      } else {
        args[key] = next;
        i += 1;
      }
    }
  }
  return args;
}

async function listUsers() {
  const [rows] = await pool.query(
    `SELECT u.user_id, u.email, u.role, u.is_active, u.last_login_at,
            u.student_id, u.lecturer_id
       FROM users u
       ORDER BY u.user_id`
  );
  if (rows.length === 0) {
    console.log("No accounts exist yet.");
    return;
  }
  console.table(rows);
}

async function resolveLecturerId(args) {
  if (args["lecturer-id"]) {
    const [rows] = await pool.execute(
      "SELECT lecturer_id FROM lecturers WHERE lecturer_id = ?",
      [args["lecturer-id"]]
    );
    if (!rows[0]) throw new Error(`No lecturer exists with lecturer_id ${args["lecturer-id"]}`);
    return Number(args["lecturer-id"]);
  }

  // Reuse a lecturers row that already matches this email, otherwise create one.
  const email = String(args.email).trim().toLowerCase();
  const [existing] = await pool.execute(
    "SELECT lecturer_id FROM lecturers WHERE email = ? LIMIT 1",
    [email]
  );
  if (existing[0]) return existing[0].lecturer_id;

  const employeeNo = args["employee-no"] || `EMP-${Date.now()}`;
  const first = args.first || "Staff";
  const last = args.last || "Member";
  const department = args.department || null;

  const [result] = await pool.execute(
    `INSERT INTO lecturers (employee_no, first_name, last_name, email, department)
     VALUES (?, ?, ?, ?, ?)`,
    [employeeNo, first, last, email, department]
  );
  console.log(`Created lecturer record (lecturer_id=${result.insertId}, employee_no=${employeeNo}).`);
  return result.insertId;
}

async function resolveStudentId(args) {
  if (!args["student-id"]) {
    throw new Error("--student-id is required for a student account (link to an existing student).");
  }
  const [rows] = await pool.execute(
    "SELECT student_id, first_name, last_name FROM students WHERE student_id = ?",
    [args["student-id"]]
  );
  if (!rows[0]) throw new Error(`No student exists with student_id ${args["student-id"]}`);
  console.log(`Linking to student: ${rows[0].first_name} ${rows[0].last_name} (id ${rows[0].student_id}).`);
  return Number(args["student-id"]);
}

async function upsertUser({ email, passwordHash, role, studentId, lecturerId }) {
  const [existing] = await pool.execute(
    "SELECT user_id FROM users WHERE email = ? LIMIT 1",
    [email]
  );

  if (existing[0]) {
    await pool.execute(
      `UPDATE users
          SET password_hash = ?, role = ?, student_id = ?, lecturer_id = ?, is_active = 1
        WHERE user_id = ?`,
      [passwordHash, role, studentId, lecturerId, existing[0].user_id]
    );
    return { userId: existing[0].user_id, created: false };
  }

  const [result] = await pool.execute(
    `INSERT INTO users (email, password_hash, role, student_id, lecturer_id, is_active)
     VALUES (?, ?, ?, ?, ?, 1)`,
    [email, passwordHash, role, studentId, lecturerId]
  );
  return { userId: result.insertId, created: true };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));

  if (args.list) {
    await listUsers();
    return;
  }

  const role = args.role;
  if (role !== "admin" && role !== "lecturer" && role !== "student") {
    throw new Error('--role must be "admin", "lecturer", or "student".');
  }
  if (!args.email || !args.password) {
    throw new Error("--email and --password are required.");
  }

  const email = String(args.email).trim().toLowerCase();
  const password = String(args.password);
  if (password.length < 8) {
    throw new Error("Password must be at least 8 characters.");
  }

  let studentId = null;
  let lecturerId = null;
  if (role === "admin" || role === "lecturer") {
    lecturerId = await resolveLecturerId(args);
  } else {
    studentId = await resolveStudentId(args);
  }

  const passwordHash = await hashPassword(password);
  const { userId, created } = await upsertUser({ email, passwordHash, role, studentId, lecturerId });

  console.log(
    `${created ? "Created" : "Updated"} ${role} account: ${email} (user_id=${userId}).`
  );
}

main()
  .catch((error) => {
    console.error("Error:", error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
