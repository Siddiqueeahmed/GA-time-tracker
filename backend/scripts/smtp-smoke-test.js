/**
 * Nodemailer smoke test — sends one test email using current .env config.
 * Run after any nodemailer or SMTP config change:
 *
 *   node scripts/smtp-smoke-test.js
 *
 * Exits 0 on success, 1 on failure.
 */

require("dotenv").config({ path: require("path").join(__dirname, "../.env") });
const nodemailer = require("nodemailer");

const { EMAIL_USER, EMAIL_PASS } = process.env;

if (!EMAIL_USER || EMAIL_USER === "your_email@islander.tamucc.edu" || !EMAIL_PASS) {
  console.error("ERROR: EMAIL_USER and EMAIL_PASS must be set and non-placeholder in .env");
  process.exit(1);
}

async function run() {
  const transporter = nodemailer.createTransport({
    host:   "smtp.office365.com",
    port:   587,
    secure: false,
    auth:   { user: EMAIL_USER, pass: EMAIL_PASS },
    tls:    { ciphers: "SSLv3" },
  });

  try {
    await transporter.verify();
    console.log("SMTP connection verified.");
  } catch (err) {
    console.error("SMTP verify failed:", err.message);
    process.exit(1);
  }

  try {
    const info = await transporter.sendMail({
      from:    `"GA Time Sheet Smoke Test" <${EMAIL_USER}>`,
      to:      EMAIL_USER,
      subject: "[smoke test] GA Time Sheet SMTP",
      text:    "This is an automated smoke test from scripts/smtp-smoke-test.js. If you received this, SMTP is working.",
    });
    console.log("Email sent. Message ID:", info.messageId);
    process.exit(0);
  } catch (err) {
    console.error("Send failed:", err.message);
    process.exit(1);
  }
}

run();
