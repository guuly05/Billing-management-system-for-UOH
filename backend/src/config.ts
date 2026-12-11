import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  DATABASE_URL: z.string().min(1),
  FRONTEND_ORIGIN: z.string().default("http://localhost:5173"),
  SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(168).default(12),
  ADMIN_EMAIL: z.preprocess(value => value === "" ? undefined : value, z.email().optional()),
  ADMIN_PASSWORD: z.preprocess(value => value === "" ? undefined : value, z.string().min(16).optional())
}).superRefine((env, ctx) => {
  if (Boolean(env.ADMIN_EMAIL) !== Boolean(env.ADMIN_PASSWORD)) {
    ctx.addIssue({ code: "custom", message: "Set both ADMIN_EMAIL and ADMIN_PASSWORD to bootstrap the first admin." });
  }
});

export const config = envSchema.parse(process.env);
export const production = config.NODE_ENV === "production";
export const allowedOrigins = new Set(config.FRONTEND_ORIGIN.split(",").map((value) => value.trim()).filter(Boolean));
