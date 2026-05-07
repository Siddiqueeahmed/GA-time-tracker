require("dotenv").config();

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

const app = express();

// ── Security headers ──────────────────────────────────────────────────────
app.use(helmet());

// ── CORS ──────────────────────────────────────────────────────────────────
const isDev = process.env.NODE_ENV !== "production";
const corsOrigins = process.env.CORS_ORIGINS
  ? process.env.CORS_ORIGINS.split(",").map(s => s.trim()).filter(Boolean)
  : isDev
    ? ["http://localhost:3000", "http://localhost:3001",
       "http://127.0.0.1:3000", "http://127.0.0.1:3001"]
    : [];

app.use(cors({ origin: corsOrigins, credentials: true }));

// ── Body parser — 50 kb limit ─────────────────────────────────────────────
app.use(express.json({ limit: "50kb" }));

// ── Rate limiters ─────────────────────────────────────────────────────────
const loginLimiter = rateLimit({
  windowMs:         15 * 60 * 1000, // 15 minutes
  max:              5,
  standardHeaders:  true,
  legacyHeaders:    false,
  message:          { error: "Too many login attempts. Please wait 15 minutes." },
});

const registerLimiter = rateLimit({
  windowMs:         60 * 60 * 1000, // 1 hour
  max:              3,
  standardHeaders:  true,
  legacyHeaders:    false,
  message:          { error: "Too many registration attempts. Please wait 1 hour." },
});

// Apply rate limits before mounting route files
app.use("/api/v1/auth/login",             loginLimiter);
app.use("/api/v1/auth/register/request",  registerLimiter);
app.use("/api/v1/auth/register/verify",   registerLimiter);

// Legacy prefixes also rate-limited (redirect layer below)
app.use("/api/auth/login",                loginLimiter);
app.use("/api/auth/register/request",     registerLimiter);
app.use("/api/auth/register/verify",      registerLimiter);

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

// ── Health check ──────────────────────────────────────────────────────────
app.get("/api/health", (_, res) => res.json({ status: "ok", version: "v1" }));

// ── Global error handler ──────────────────────────────────────────────────
app.use((err, _req, res, _next) => {
  const logger = require("./lib/logger");
  logger.error({ err }, "Unhandled error");
  res.status(500).json({ error: "Internal server error." });
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  const logger = require("./lib/logger");
  logger.info(
    { port: PORT, env: process.env.NODE_ENV || "production" },
    "GA Time Tracker API started"
  );
});
