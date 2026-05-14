/**
 * Structured logger using pino.
 * In development, output is pretty-printed via pino-pretty.
 * In production, output is JSON (stdout).
 */

const pino = require("pino");

const isDev = process.env.NODE_ENV !== "production";

const logger = pino(
  {
    level: process.env.LOG_LEVEL || "info",
  },
  isDev
    ? pino.transport({
        target: "pino-pretty",
        options: { colorize: true, translateTime: "SYS:standard", ignore: "pid,hostname" },
      })
    : undefined
);

module.exports = logger;
