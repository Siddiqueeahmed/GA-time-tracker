require("dotenv").config();

// ── Sentry (no-op when SENTRY_DSN is unset) ──────────────────────────────
const Sentry = require("@sentry/node");
if (process.env.SENTRY_DSN) {
  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    environment: process.env.NODE_ENV || "production",
    tracesSampleRate: 0.1,
  });
}

// ── JWT_SECRET guard ──────────────────────────────────────────────────────
if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  console.error(
    "FATAL: JWT_SECRET is missing or shorter than 32 characters. " +
    "Set a strong secret in your .env file before starting the server."
  );
  process.exit(1);
}

const express      = require("express");
const cors         = require("cors");
const helmet       = require("helmet");
const rateLimit    = require("express-rate-limit");
const cookieParser = require("cookie-parser");
const path         = require("path");
const fs           = require("fs");

const app = express();

// ── Security headers ──────────────────────────────────────────────────────
app.use(helmet());

// ── CORS ──────────────────────────────────────────────────────────────────
const isDev = process.env.NODE_ENV !== "production";
const corsOrigins = process.env.CORS_ORIGINS
  ? process.env.CORS_ORIGINS.split(",").map(s => s.trim()).filter(Boolean)
  : isDev
    ? ["http://localhost:3000", "http://localhost:3001",
       "http://127.0.0.1:3000", "http://127.0.0.1:3001",
       "http://localhost:5173", "http://127.0.0.1:5173"]
    : [];

app.use(cors({ origin: corsOrigins, credentials: true }));

// ── Body parser + cookies ─────────────────────────────────────────────────
app.use(express.json({ limit: "50kb" }));
app.use(cookieParser());

// ── Rate limiters ─────────────────────────────────────────────────────────
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, max: 5,
  standardHeaders: true, legacyHeaders: false,
  message: { error: "Too many login attempts. Please wait 15 minutes." },
});

const registerLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, max: 3,
  standardHeaders: true, legacyHeaders: false,
  message: { error: "Too many registration attempts. Please wait 1 hour." },
});

const exportLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, max: 10,
  standardHeaders: true, legacyHeaders: false,
  message: { error: "Too many export requests. Please wait 1 hour." },
});

// Apply rate limits before mounting route files
app.use("/api/v1/auth/login",             loginLimiter);
app.use("/api/v1/auth/register/request",  registerLimiter);
app.use("/api/v1/auth/register/verify",   registerLimiter);
app.use("/api/v1/auth/password/request",  registerLimiter);
app.use("/api/v1/auth/password/verify",   registerLimiter);
app.use("/api/v1/entries/export",         exportLimiter);

// Legacy prefixes also rate-limited (redirect layer below)
app.use("/api/auth/login",               loginLimiter);
app.use("/api/auth/register/request",    registerLimiter);
app.use("/api/auth/register/verify",     registerLimiter);

// ── Routes (v1) ───────────────────────────────────────────────────────────
app.use("/api/v1/auth",    require("./routes/auth"));
app.use("/api/v1/entries", require("./routes/entries"));
app.use("/api/v1/admin",   require("./routes/admin"));

// ── Backwards-compat redirect: /api/* → /api/v1/* ────────────────────────
const SUNSET_DATE = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toUTCString();
app.use("/api", (req, res, next) => {
  if (req.path.startsWith("/v1/") || req.path === "/health") return next();
  res.setHeader("Sunset", SUNSET_DATE);
  res.setHeader("Link", `</api/v1${req.path}>; rel="successor-version"`);
  res.redirect(307, `/api/v1${req.path}`);
});

// ── Quick health ping (no checks) ────────────────────────────────────────
app.get("/api/health", (_, res) => res.json({ status: "ok", version: "v1" }));

// ── /healthz — full readiness check ─────────────────────────────────────
app.get("/healthz", async (req, res) => {
  const db = require("./db");
  const checks = {};

  // 1. Database
  try {
    db.raw.prepare("SELECT 1").get();
    checks.db = true;
  } catch {
    checks.db = false;
  }

  // 2. Most recent rolling backup < 1 hour old
  try {
    const rollingDir = path.join(__dirname, "backups/rolling");
    const files = fs.readdirSync(rollingDir)
      .filter(f => /^backup-\d{4}-\d{2}-\d{2}-\d{4}\.db$/.test(f))
      .sort();
    if (files.length === 0) {
      checks.backupRecent = false;
    } else {
      const newest = fs.statSync(path.join(rollingDir, files[files.length - 1]));
      checks.backupRecent = (Date.now() - newest.mtimeMs) < 60 * 60 * 1000;
    }
  } catch {
    checks.backupRecent = false;
  }

  // 3. Disk free space > 1 GB
  try {
    const stat = await fs.promises.statfs(__dirname);
    const freeBytes = stat.bavail * stat.bsize;
    checks.diskOk = freeBytes > 1024 * 1024 * 1024;
  } catch {
    checks.diskOk = true; // statfs may not exist on all platforms; don't fail healthz
  }

  // 4. SMTP (set by startup check below)
  checks.smtp = smtpHealthy;

  const healthy = checks.db && checks.backupRecent && checks.diskOk;
  res.status(healthy ? 200 : 503).json({ healthy, checks });
});

// ── Sentry error handler (must come before custom handler) ───────────────
if (process.env.SENTRY_DSN) {
  Sentry.setupExpressErrorHandler(app);
}

// ── Global error handler ──────────────────────────────────────────────────
app.use((err, _req, res, _next) => {
  const logger = require("./lib/logger");
  logger.error({ err }, "Unhandled error");
  res.status(500).json({ error: "Internal server error." });
});

// ── Startup tasks (only when running as main server) ─────────────────────
let smtpHealthy = false;

if (require.main === module) {
  const PORT   = process.env.PORT || 5000;
  const logger = require("./lib/logger");

  app.listen(PORT, () => {
    logger.info({ port: PORT, env: process.env.NODE_ENV || "production" }, "GA Time Tracker API started");

    // Async SMTP probe — warning only, never fatal
    const emailConfigured =
      process.env.EMAIL_USER &&
      process.env.EMAIL_USER !== "your_email@islander.tamucc.edu" &&
      process.env.EMAIL_PASS;

    if (emailConfigured) {
      const nodemailer = require("nodemailer");
      const transporter = nodemailer.createTransport({
        host: "smtp.office365.com", port: 587, secure: false,
        auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASS },
        tls:  { ciphers: "SSLv3" },
      });
      transporter.verify()
        .then(() => {
          smtpHealthy = true;
          logger.info("SMTP connection verified.");
        })
        .catch(err => {
          smtpHealthy = false;
          logger.warn({ err: err.message }, "SMTP verify failed — email will not work.");
        });
    } else {
      logger.warn("EMAIL_USER/EMAIL_PASS not configured — email disabled.");
    }
  });
}

module.exports = app;
