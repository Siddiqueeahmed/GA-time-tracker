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

// ─── Constants ───────────────────────────────────────────────────────────

const ACCESS_TTL  = 15 * 60;           // 15 minutes (seconds)
const REFRESH_TTL = 30 * 24 * 60 * 60; // 30 days   (seconds)
const IS_SECURE   = process.env.NODE_ENV === "production";

// ─── Cookie helpers ───────────────────────────────────────────────────────

function setRefreshCookie(res, token, maxAgeMs) {
  res.cookie("rt", token, {
    httpOnly: true,
    secure:   IS_SECURE,
    sameSite: "Strict",
    path:     "/api/v1/auth/",
    maxAge:   maxAgeMs,
  });
}

function setCsrfCookie(res, token, maxAgeMs) {
  res.cookie("ga_csrf", token, {
    httpOnly: false, // must be JS-readable for double-submit pattern
    secure:   IS_SECURE,
    sameSite: "Strict",
    path:     "/",
    maxAge:   maxAgeMs,
  });
}

function clearAuthCookies(res) {
  res.clearCookie("rt",      { path: "/api/v1/auth/", httpOnly: true,  secure: IS_SECURE, sameSite: "Strict" });
  res.clearCookie("ga_csrf", { path: "/",             httpOnly: false, secure: IS_SECURE, sameSite: "Strict" });
}

// ─── CSRF double-submit middleware ────────────────────────────────────────

function csrfCheck(req, res, next) {
  const csrfCookie = req.cookies && req.cookies.ga_csrf;
  const csrfHeader = req.headers["x-csrf-token"];
  if (!csrfCookie || csrfCookie !== csrfHeader) {
    return res.status(403).json({ error: "CSRF check failed." });
  }
  next();
}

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

function makeAccessToken(userId, username, role) {
  const jti = uuidv4();
  return {
    token: jwt.sign({ userId, username, role, jti }, process.env.JWT_SECRET, { expiresIn: ACCESS_TTL }),
    jti,
  };
}

async function issueSession(userId, username, role) {
  const { token: accessToken, jti } = makeAccessToken(userId, username, role);
  const refreshToken = crypto.randomBytes(32).toString("hex");
  const refreshHash  = await bcrypt.hash(refreshToken, 10);
  const csrfToken    = crypto.randomBytes(24).toString("hex");
  const now          = Date.now();
  const maxAge       = REFRESH_TTL * 1000;

  db.sessions.insert({
    jti,
    user_id:         userId,
    refresh_hash:    refreshHash,
    expires_at:      now + maxAge,
    created_at:      now,
    revoked_at:      null,
    replaced_by_jti: null,
  });

  return { accessToken, refreshToken, csrfToken, jti, maxAge };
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

  logger.info({ ip, userAgent, username: username.trim(), success: !!valid }, "auth.login");

  if (!valid) {
    return res.status(401).json({ error: "Invalid username or password." });
  }

  const { accessToken, refreshToken, csrfToken, maxAge } =
    await issueSession(user.id, user.username, user.role);

  setRefreshCookie(res, refreshToken, maxAge);
  setCsrfCookie(res, csrfToken, maxAge);

  res.json({
    token: accessToken,
    user:  { username: user.username, name: user.name, role: user.role, initials: user.initials,
             canManualEntry: user.can_manual_entry === 1 },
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

  const code      = String(Math.floor(100000 + Math.random() * 900000));
  const expiresAt = Date.now() + 15 * 60 * 1000;
  const [passHash, codeHash] = await Promise.all([
    bcrypt.hash(password, 10),
    bcrypt.hash(code, 10),
  ]);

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

  let emailSent = false;
  try {
    emailSent = await sendVerificationEmail(email, uname, code);
  } catch (err) {
    logger.error({ err: err.message }, "Email send failed");
  }

  logger.info({ ip, userAgent, username: uname, emailSent }, "auth.register.request");

  const isDev = process.env.NODE_ENV !== "production";
  const payload = { sent: emailSent };
  if (isDev && !emailSent) payload.devCode = code;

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

  if (!record)
    return res.status(400).json({ error: "No pending verification found for this email." });

  if ((record.attempts || 0) >= 5)
    return res.status(400).json({ error: "Too many incorrect attempts. Please request a new code." });

  if (Date.now() > record.expires_at)
    return res.status(400).json({ error: "Code expired. Go back and request a new one." });

  const codeOk = await bcrypt.compare(code.trim(), record.code_hash);
  if (!codeOk) {
    db.verifyCodes.update(r => r.id === record.id, { attempts: (record.attempts || 0) + 1 });
    return res.status(400).json({ error: "Incorrect code. Please try again." });
  }

  db.verifyCodes.update(r => r.id === record.id, { used: 1 });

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

  const { accessToken, refreshToken, csrfToken, maxAge } =
    await issueSession(userId, record.username, "Graduate Assistant");

  setRefreshCookie(res, refreshToken, maxAge);
  setCsrfCookie(res, csrfToken, maxAge);

  res.json({
    token: accessToken,
    user:  { username: record.username, name: record.name, role: "Graduate Assistant", initials,
             canManualEntry: false },
  });
});

// ─── POST /refresh ────────────────────────────────────────────────────────

router.post("/refresh", csrfCheck, async (req, res) => {
  const rt = req.cookies && req.cookies.rt;
  if (!rt) return res.status(401).json({ error: "No refresh token." });

  const now = Date.now();

  // Search all non-expired sessions (both revoked and active) for reuse detection
  const allNonExpired = db.sessions.filter(s => s.expires_at > now);

  let matched = null;
  for (const s of allNonExpired) {
    if (await bcrypt.compare(rt, s.refresh_hash)) { matched = s; break; }
  }

  if (!matched) {
    clearAuthCookies(res);
    return res.status(401).json({ error: "Invalid or expired refresh token." });
  }

  // Reuse detection: token was already consumed
  if (matched.revoked_at) {
    logger.warn(
      { userId: matched.user_id, jti: matched.jti, replacedBy: matched.replaced_by_jti },
      "refresh_reuse_detected"
    );
    // Revoke ALL sessions for this user — force full re-login
    db.sessions.update(s => s.user_id === matched.user_id, { revoked_at: now });
    clearAuthCookies(res);
    return res.status(401).json({ error: "Security alert: session invalidated. Please sign in again." });
  }

  const user = db.users.find(u => u.id === matched.user_id);
  if (!user) { clearAuthCookies(res); return res.status(401).json({ error: "User not found." }); }

  const { accessToken, refreshToken: newRt, csrfToken, jti: newJti, maxAge } =
    await issueSession(user.id, user.username, user.role);

  // Rotate: record which session succeeded this one, then revoke
  db.sessions.update(s => s.jti === matched.jti, {
    revoked_at:      now,
    replaced_by_jti: newJti,
  });

  setRefreshCookie(res, newRt, maxAge);
  setCsrfCookie(res, csrfToken, maxAge);

  res.json({
    token: accessToken,
    user:  { username: user.username, name: user.name, role: user.role, initials: user.initials,
             canManualEntry: user.can_manual_entry === 1 },
  });
});

// ─── POST /logout ─────────────────────────────────────────────────────────

router.post("/logout", csrfCheck, (req, res) => {
  const auth = req.headers.authorization;
  if (auth && auth.startsWith("Bearer ")) {
    try {
      const payload = jwt.verify(auth.slice(7), process.env.JWT_SECRET);
      db.sessions.update(s => s.jti === payload.jti, { revoked_at: Date.now() });
    } catch { /* expired token — session already invalid */ }
  }
  clearAuthCookies(res);
  res.json({ ok: true });
});

// ─── POST /password/request ───────────────────────────────────────────────

router.post("/password/request", async (req, res) => {
  const { email } = req.body || {};
  const ip        = req.ip;
  const userAgent = req.headers["user-agent"] || "";

  if (!email || typeof email !== "string" || !email.includes("@"))
    return res.status(400).json({ error: "A valid email address is required." });

  // Always respond 200 to avoid leaking whether the email exists
  const user = db.users.find(u => u.email === email.trim().toLowerCase());
  logger.info({ ip, userAgent, email: email.trim(), found: !!user }, "auth.password.request");

  if (!user) return res.json({ sent: true }); // silent — don't reveal non-existence

  const code      = String(Math.floor(100000 + Math.random() * 900000));
  const expiresAt = Date.now() + 15 * 60 * 1000;
  const codeHash  = await bcrypt.hash(code, 10);

  // Remove any existing unused reset codes for this email
  db.verifyCodes.remove(r => r.email === email && r.action === "reset" && !r.used);
  db.verifyCodes.insert({
    id:            uuidv4(),
    email:         email.trim().toLowerCase(),
    code_hash:     codeHash,
    username:      user.username,
    password_hash: null,
    name:          null,
    identifier:    null,
    action:        "reset",
    expires_at:    expiresAt,
    used:          0,
    attempts:      0,
    created_at:    Date.now(),
  });

  let emailSent = false;
  try {
    const emailConfigured =
      process.env.EMAIL_USER &&
      process.env.EMAIL_USER !== "your_email@islander.tamucc.edu";

    if (emailConfigured) {
      const nodemailer = require("nodemailer");
      const transporter = nodemailer.createTransport({
        host: "smtp.office365.com", port: 587, secure: false,
        auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASS },
        tls:  { ciphers: "SSLv3" },
      });
      await transporter.sendMail({
        from:    `"GA Time Sheet" <${process.env.EMAIL_USER}>`,
        to:      email,
        subject: "Reset your GA Time Sheet password",
        html: `
          <div style="font-family:sans-serif;max-width:480px;margin:auto">
            <h2>Password Reset</h2>
            <p>Use the code below to reset your password. It expires in <strong>15 minutes</strong>.</p>
            <p style="font-size:40px;font-weight:bold;letter-spacing:10px;
                      background:#f5f5f5;padding:16px 24px;border-radius:8px;
                      display:inline-block;color:#111">${escapeHtml(code)}</p>
            <p>If you didn&apos;t request this, you can safely ignore this email.</p>
          </div>`,
      });
      emailSent = true;
    }
  } catch (err) {
    logger.error({ err: err.message }, "Password reset email failed");
  }

  const isDev = process.env.NODE_ENV !== "production";
  const payload = { sent: emailSent };
  if (isDev && !emailSent) payload.devCode = code;

  res.json(payload);
});

// ─── POST /password/verify ────────────────────────────────────────────────

router.post("/password/verify", async (req, res) => {
  const { email, code, newPassword } = req.body || {};
  const ip        = req.ip;
  const userAgent = req.headers["user-agent"] || "";

  if (!email || !code || !newPassword)
    return res.status(400).json({ error: "email, code, and newPassword are required." });
  if (newPassword.length < 8)
    return res.status(400).json({ error: "Password must be at least 8 characters." });

  const record = db.verifyCodes
    .filter(r => r.email === email.trim().toLowerCase() && r.action === "reset" && !r.used)
    .sort((a, b) => b.created_at - a.created_at)[0];

  if (!record)
    return res.status(400).json({ error: "No pending reset found for this email." });

  if ((record.attempts || 0) >= 5)
    return res.status(400).json({ error: "Too many incorrect attempts. Please request a new code." });

  if (Date.now() > record.expires_at)
    return res.status(400).json({ error: "Code expired. Please request a new one." });

  const codeOk = await bcrypt.compare(code.trim(), record.code_hash);
  if (!codeOk) {
    db.verifyCodes.update(r => r.id === record.id, { attempts: (record.attempts || 0) + 1 });
    logger.info({ ip, userAgent, email: email.trim() }, "auth.password.verify.wrong_code");
    return res.status(400).json({ error: "Incorrect code. Please try again." });
  }

  const newHash = await bcrypt.hash(newPassword, 10);

  // Mark code used, update password, revoke all sessions — atomic
  db.transaction(() => {
    db.verifyCodes.update(r => r.id === record.id, { used: 1 });
    db.users.update(u => u.username === record.username, { password_hash: newHash });
    // Revoke all sessions to force re-login with new password
    const user = db.users.find(u => u.username === record.username);
    if (user) {
      db.sessions.update(s => s.user_id === user.id && !s.revoked_at, { revoked_at: Date.now() });
    }
  });

  logger.info({ ip, userAgent, username: record.username }, "auth.password.verify.success");
  res.json({ ok: true });
});

module.exports = router;
