const { z } = require("zod");

const timeRegex = /^\d{2}:\d{2}$/;

const entrySchema = z.object({
  date:     z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "date must be YYYY-MM-DD"),
  timeIn:   z.string().regex(timeRegex, "timeIn must be HH:MM"),
  timeOut:  z.string().regex(timeRegex, "timeOut must be HH:MM"),
  lunchOut: z.string().regex(timeRegex, "lunchOut must be HH:MM").nullable().optional(),
  lunchIn:  z.string().regex(timeRegex, "lunchIn must be HH:MM").nullable().optional(),
  breaks:   z.array(
    z.object({
      start: z.string().regex(timeRegex),
      end:   z.string().regex(timeRegex),
    })
  ).optional().default([]),
});

module.exports = entrySchema;
