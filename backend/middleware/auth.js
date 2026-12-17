const jwt = require("jsonwebtoken");
const db = require("../db");

async function auth(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token) return res.status(401).json({ message: "Please log in to continue." });

  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    const result = await db.query("SELECT id, name, email, role, created_at FROM users WHERE id=$1", [payload.id]);
    if (!result.rows[0]) {
      return res.status(401).json({ message: "Account not found. Please log in again." });
    }
    req.user = result.rows[0];
    next();
  } catch {
    return res.status(401).json({ message: "Your session has expired. Please log in again." });
  }
}

function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== "admin") {
    return res.status(403).json({ message: "Admin access required." });
  }
  next();
}

module.exports = { auth, requireAdmin };
