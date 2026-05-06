const express    = require("express");
const bcrypt     = require("bcryptjs");
const jwt        = require("jsonwebtoken");
const crypto     = require("crypto");
const nodemailer = require("nodemailer");
const { v4: uuidv4 } = require("uuid");
const db     = require("../db");
const logger = require("../lib/logger");
const validateBody = require("../middleware/validateBody");
const loginSchema  = require("../schemas/login.schema");
const { registerRequestSchema, registerVerifySchema } = require("../schemas/register.schema");

const router = express.Router();

// ─── Helpers ─────────────────────────────────────────────────────────────

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#x27;");
}

function toDisplayName(username) {
  return username
    .split(".")
    .map(p => p.charAt(0).toUpperCase() + p.slice(1).toLowerCase())
    .join(" ");
}

const ACCESS_TTL  = 15 * 60;           // 15 minutes (seconds)
const REFRESH_TTL = 30 * 24 * 60 * 60; // 30 days   (seconds)

function makeAccessToken(userId, username, role) {
  const jti = uuidv4();
  return {
    token: jwt.sign({ userId, username, role, jti }, process.env.JWT_SECRET, { expiresIn: ACCESS_TTL }),
    jti,
  };
}

async function issueSession(userId, username, role) {
  const { token: accessToken, jti } = makeAccessToken(userId, username, role);
  const refreshToken  = crypto.randomBytes(32).toString("hex");
  const refreshHash   = await bcrypt.hash(refreshToken, 10);
  const now           = Date.now();

  db.sessions.insert({
    jti,
    user_id:      userId,
    refresh_hash: refreshHash,
    expires_at:   now + REFRESH_TTL * 1000,
    created_at:   now,
    revoked_at:   null,
  });

  return { accessToken, refreshToken };
}

async function sendVerificationEmail(toEmail, username, code) {
  const emailConfigured =
    process.env.EMAIL_USER &&
    process.env.EMAIL_USER !== "your_email@islander.tamucc.edu";

  if (!emailConfigured) return false;

  const transporter = nodemailer.createTransport({
    host: "smtp.office365.com",
    port: 587,
    secure: false,
    auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASS },
    tls:  { ciphers: "SSLv3" },
  });

  await transporter.sendMail({
    from:    `"GA Time Sheet" <${process.env.EMAIL_USER}>`,
    to:      toEmail,
    subject: "Your GA Time Sheet verification code",
    html: `
      <div style="font-family:sans-serif;max-width:480px;margin:0 auto">
        <h2 style="color:#c8f135;font-family:sans-serif">GA Time Sheet</h2>
        <p>Hi <strong>${escapeHtml(username)}</strong>,</p>
        <p>Your verification code is:</p>
        <p style="font-size:40px;font-weight:bold;letter-spacing:10px;
                  background:#f5f5f5;padding:16px 24px;border-radius:8px;
                  display:inline-block;color:#111">${escapeHtml(code)}</p>
        <p>This code expires in <strong>15 minutes</strong>.</p>
        <p style="color:#999;font-size:12px">
          If you didn&apos;t request this, you can safely ignore this email.
        </p>
      </div>`,
  });
  return true;
}

// ─── POST /login ──────────────────────────────────────────────────────────

router.post("/login", validateBody(loginSchema), async (req, res) => {
  const { username, password } = req.body || {};
  const ip        = req.ip;
  const userAgent = req.headers["user-agent"] || "";

  if (!username || !password) {
    return res.status(400).json({ error: "Username and password are required." });
  }

  const user = db.users.find(r => r.username === username.trim());
  const valid = user && await bcrypt.compare(password, user.password_hash);

  logger.info(
    { ip, userAgent, username: username.trim(), success: !!valid },
    "auth.login"
  );

  if (!valid) {
    return res.status(401).json({ error: "Invalid username or password." });
  }

  const { accessToken, refreshToken } = await issueSession(user.id, user.username, user.role);
  res.json({
    token:        accessToken,
    refreshToken,
    user: { username: user.username, name: user.name, role: user.role, initials: user.initials },
  });
});

// ─── POST /register/request ───────────────────────────────────────────────

router.post("/register/request", validateBody(registerRequestSchema), async (req, res) => {
  const { identifier, email, username, password } = req.body || {};
  const ip        = req.ip;
  const userAgent = req.headers["user-agent"] || "";

  if (!email || !username || !password)
    return res.status(400).json({ error: "Missing required fields." });

  if (!/^[a-zA-Z0-9._-]{3,30}$/.test(username.trim()))
    return res.status(400).json({ error: "Invalid username format." });

  const uname = username.trim().toLowerCase();
  if (db.users.find(r => r.username === uname))
    return res.status(409).json({ error: "Username is already taken." });

  // Generate code and store pending registration
  const code      = String(Math.floor(100000 + Math.random() * 900000));
  const expiresAt = Date.now() + 15 * 60 * 1000;
  const [passHash, codeHash] = await Promise.all([
    bcrypt.hash(password, 10),
    bcrypt.hash(code, 10),
  ]);

  // Remove any previous unused code for this email
  db.verifyCodes.remove(r => r.email === email && !r.used);

  db.verifyCodes.insert({
    id:            uuidv4(),
    email,
    code_hash:     codeHash,
    username:      uname,
    password_hash: passHash,
    name:          toDisplayName(uname),
    identifier:    identifier || "",
    expires_at:    expiresAt,
    used:          0,
    attempts:      0,
    created_at:    Date.now(),
  });

  // Attempt to send email
  let emailSent = false;
  try {
    emailSent = await sendVerificationEmail(email, uname, code);
  } catch (err) {
    logger.error({ err: err.message }, "Email send failed");
  }

  logger.info({ ip, userAgent, username: uname, emailSent }, "auth.register.request");

  const isDev = process.env.NODE_ENV !== "production";

  // Only return devCode in development AND only when email actually failed
  const payload = { sent: emailSent };
  if (isDev && !emailSent) {
    payload.devCode = code;
  }

  res.json(payload);
});

// ─── POST /register/verify ────────────────────────────────────────────────

router.post("/register/verify", validateBody(registerVerifySchema), async (req, res) => {
  const { email, code } = req.body || {};
  const ip        = req.ip;
  const userAgent = req.headers["user-agent"] || "";

  if (!email || !code)
    return res.status(400).json({ error: "Email and code are required." });

  const record = db.verifyCodes
    .filter(r => r.email === email && !r.used)
    .sort((a, b) => b.created_at - a.created_at)[0];

  if (!record) {
    return res.status(400).json({ error: "No pending verification found for this email." });
  }

  // Lock after 5 wrong attempts
  if ((record.attempts || 0) >= 5) {
    return res.status(400).json({ error: "Too many incorrect attempts. Please request a new code." });
  }

  if (Date.now() > record.expires_at)
    return res.status(400).json({ error: "Code expired. Go back and request a new one." });

  const codeOk = await bcrypt.compare(code.trim(), record.code_hash);
  if (!codeOk) {
    db.verifyCodes.update(r => r.id === record.id, { attempts: (record.attempts || 0) + 1 });
    return res.status(400).json({ error: "Incorrect code. Please try again." });
  }

  // Mark code as used
  db.verifyCodes.update(r => r.id === record.id, { used: 1 });

  // Create the user
  const userId   = uuidv4();
  const initials = record.username.slice(0, 2).toUpperCase();
  db.users.insert({
    id:            userId,
    username:      record.username,
    password_hash: record.password_hash,
    name:          record.name,
    role:          "Graduate Assistant",
    initials,
    email,
    identifier:    record.identifier,
    created_at:    Date.now(),
  });

  logger.info({ ip, userAgent, username: record.username }, "auth.register.verify.success");

  const { accessToken, refreshToken } = await issueSession(userId, record.username, "Graduate Assistant");
  res.json({
    token:        accessToken,
    refreshToken,
    user: { username: record.username, name: record.name, role: "Graduate Assistant", initials },
  });
});

// ─── POST /refresh ────────────────────────────────────────────────────────

router.post("/refresh", async (req, res) => {
  const { refreshToken } = req.body || {};
  if (!refreshToken)
    return res.status(400).json({ error: "refreshToken is required." });

  // Find all non-revoked, non-expired sessions and bcrypt-compare
  const now      = Date.now();
  const sessions = db.sessions.filter(s => !s.revoked_at && s.expires_at > now);

  let matched = null;
  for (const s of sessions) {
    if (await bcrypt.compare(refreshToken, s.refresh_hash)) { matched = s; break; }
  }

  if (!matched) return res.status(401).json({ error: "Invalid or expired refresh token." });

  // Revoke old session (rotation)
  db.sessions.update(s => s.jti === matched.jti, { revoked_at: now });

  const user = db.users.find(u => u.id === matched.user_id);
  if (!user) return res.status(401).json({ error: "User not found." });

  const { accessToken, refreshToken: newRefresh } = await issueSession(user.id, user.username, user.role);
  res.json({ token: accessToken, refreshToken: newRefresh });
});

// ─── POST /logout ─────────────────────────────────────────────────────────

router.post("/logout", (req, res) => {
  const auth = req.headers.authorization;
  if (auth && auth.startsWith("Bearer ")) {
    try {
      const payload = require("jsonwebtoken").verify(auth.slice(7), process.env.JWT_SECRET);
      db.sessions.update(s => s.jti === payload.jti, { revoked_at: Date.now() });
    } catch { /* expired token — session already invalid */ }
  }
  res.json({ ok: true });
});

module.exports = router;
