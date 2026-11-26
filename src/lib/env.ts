import { z } from "zod";

/** Empty strings in .env files ("GEMINI_MODEL=") mean "not set". */
const optional = z.preprocess(
  (v) => (v === "" ? undefined : v),
  z.string().optional(),
);

const EnvSchema = z.object({
  MONGODB_URI: z
    .string()
    .min(1, "MONGODB_URI is required (MongoDB Atlas connection string)"),
  MONGODB_DB: z.preprocess(
    (v) => (v === "" ? undefined : v),
    z.string().default("insurance_rater"),
  ),
  GEMINI_API_KEY: optional,
  GEMINI_MODEL: optional,
  MAX_UPLOAD_MB: z.preprocess(
    (v) => (v === "" ? undefined : v),
    z.coerce.number().positive().default(25),
  ),
  ACCESS_CODE: optional,
});

export type Env = z.infer<typeof EnvSchema>;

let cached: Env | undefined;

/**
 * Validated server-side environment. Read lazily (at request time, never at build time) so the
 * Docker image can be built without secrets. Error messages name the variable, never its value.
 */
export function getEnv(): Env {
  if (cached) return cached;
  const parsed = EnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const problems = parsed.error.issues
      .map((i) => `${i.path.join(".")}: ${i.message}`)
      .join("; ");
    throw new Error(`Invalid environment configuration — ${problems}`);
  }
  cached = parsed.data;
  return cached;
}
