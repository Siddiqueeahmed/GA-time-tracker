const { z } = require("zod");

const loginSchema = z.object({
  username: z.string().min(1, "Username is required").trim(),
  password: z.string().min(1, "Password is required"),
});

module.exports = loginSchema;
