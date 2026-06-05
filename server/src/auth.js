const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");

const JWT_SECRET = process.env.JWT_SECRET;
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || "8h";
const SALT_ROUNDS = 12;

if (!JWT_SECRET) {
  // Fail fast: an unset secret means tokens could be forged with an empty key.
  // eslint-disable-next-line no-console
  console.error(
    "[auth] JWT_SECRET is not set. Add it to server/.env before starting the server."
  );
}

async function hashPassword(plainPassword) {
  return bcrypt.hash(String(plainPassword), SALT_ROUNDS);
}

async function verifyPassword(plainPassword, passwordHash) {
  if (!passwordHash) return false;
  return bcrypt.compare(String(plainPassword), passwordHash);
}

function signToken(user) {
  // Keep the token payload small and non-sensitive — never include the hash.
  const payload = {
    sub: user.user_id,
    role: user.role,
    email: user.email,
    student_id: user.student_id ?? null,
    lecturer_id: user.lecturer_id ?? null
  };

  return jwt.sign(payload, JWT_SECRET, { expiresIn: JWT_EXPIRES_IN });
}

function verifyToken(token) {
  return jwt.verify(token, JWT_SECRET);
}

function extractBearerToken(req) {
  const header = req.headers.authorization || "";
  const [scheme, value] = header.split(" ");
  if (scheme === "Bearer" && value) {
    return value.trim();
  }
  return null;
}

// Express middleware: rejects the request unless a valid token is present.
function requireAuth(req, res, next) {
  const token = extractBearerToken(req);

  if (!token) {
    return res.status(401).json({ message: "Authentication required" });
  }

  try {
    req.user = verifyToken(token);
    return next();
  } catch (error) {
    const message =
      error.name === "TokenExpiredError"
        ? "Session expired. Please sign in again."
        : "Invalid or expired session";
    return res.status(401).json({ message });
  }
}

// Express middleware factory: requires the authenticated user to hold one of the roles.
function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ message: "Authentication required" });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ message: "You do not have access to this resource" });
    }
    return next();
  };
}

module.exports = {
  hashPassword,
  verifyPassword,
  signToken,
  verifyToken,
  requireAuth,
  requireRole
};
