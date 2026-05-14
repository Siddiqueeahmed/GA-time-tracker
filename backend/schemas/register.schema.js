const { z } = require("zod");

const registerRequestSchema = z.object({
  identifier: z.string().optional(),
  email:      z.string().email("A valid email is required"),
  username:   z.string()
    .min(3,  "Username must be at least 3 characters")
    .max(30, "Username must be at most 30 characters")
    .regex(/^[a-zA-Z0-9._-]+$/, "Username may only contain letters, numbers, . _ -"),
  password:   z.string().min(8, "Password must be at least 8 characters"),
});

const registerVerifySchema = z.object({
  email: z.string().email("A valid email is required"),
  code:  z.string().length(6, "Code must be 6 digits").regex(/^\d{6}$/, "Code must be numeric"),
});

module.exports = { registerRequestSchema, registerVerifySchema };
