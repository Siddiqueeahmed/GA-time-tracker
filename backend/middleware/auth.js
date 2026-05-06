const jwt = require("jsonwebtoken");
const db  = require("../db");

module.exports = function authMiddleware(req, res, next) {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Unauthorized — no token provided." });
  }
  try {
    const payload = jwt.verify(auth.slice(7), process.env.JWT_SECRET);

    // Reject if the session was explicitly revoked (logout)
    if (payload.jti) {
      const session = db.sessions.find(s => s.jti === payload.jti);
      if (session && session.revoked_at) {
        return res.status(401).json({ error: "Session revoked. Please sign in again." });
      }
    }

    req.userId   = payload.userId;
    req.username = payload.username;
    req.role     = payload.role;
    req.jti      = payload.jti;
    next();
  } catch {
    res.status(401).json({ error: "Invalid or expired token. Please sign in again." });
  }
};
