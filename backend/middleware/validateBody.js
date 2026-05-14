/**
 * validateBody(schema) — Zod body validation middleware.
 *
 * Usage:
 *   router.post("/login", validateBody(loginSchema), handler);
 *
 * On validation failure: returns 400 with { error: "<message>", details: [...] }
 * On success: replaces req.body with the parsed/coerced value and calls next().
 */

const { ZodError } = require("zod");

function validateBody(schema) {
  return (req, res, next) => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      const details = result.error.errors.map(e => ({
        path:    e.path.join("."),
        message: e.message,
      }));
      return res.status(400).json({
        error:   details[0]?.message || "Validation failed",
        details,
      });
    }
    req.body = result.data;
    next();
  };
}

module.exports = validateBody;
