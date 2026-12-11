import "dotenv/config";
import { randomUUID } from "node:crypto";
import cors from "cors";
import cookieParser from "cookie-parser";
import express from "express";
import rateLimit from "express-rate-limit";
import helmet from "helmet";
import { allowedOrigins, config, production } from "./config.js";
import { prisma } from "./lib/prisma.js";
import { enforceBrowserOrigin } from "./middleware/origin.js";
import { errorHandler, notFound } from "./middleware/errors.js";
import { accountsRouter } from "./routes/accounts.js";
import { authRouter, bootstrapAdmin } from "./routes/auth.js";
import { invoicesRouter } from "./routes/invoices.js";
import { paymentsRouter } from "./routes/payments.js";
import { studentsRouter } from "./routes/students.js";
import { termsRouter } from "./routes/terms.js";

const app = express();
app.disable("x-powered-by");
if (production) app.set("trust proxy", 1);
app.use((req, res, next) => {
  req.requestId = req.get("x-request-id")?.slice(0, 80) || randomUUID();
  res.setHeader("x-request-id", req.requestId);
  next();
});
app.use(helmet());
app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.has(origin)) return callback(null, true);
    return callback(null, false);
  },
  credentials: true,
  methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Idempotency-Key", "X-Request-Id"]
}));
app.use(express.json({ limit: "64kb", strict: true }));
app.use(cookieParser());
app.use("/api", enforceBrowserOrigin);
app.use("/api", rateLimit({ windowMs: 60_000, limit: 180, standardHeaders: "draft-8", legacyHeaders: false }));

app.get("/api/health", async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return res.json({ status: "ok", database: "connected" });
  } catch {
    return res.status(503).json({ status: "unavailable", database: "unavailable" });
  }
});
app.use("/api/auth", authRouter);
app.use("/api/accounts", accountsRouter);
app.use("/api/students", studentsRouter);
app.use("/api/terms", termsRouter);
app.use("/api/invoices", invoicesRouter);
app.use("/api/payments", paymentsRouter);
app.use(notFound);
app.use(errorHandler);

const server = app.listen(config.PORT, "0.0.0.0", async () => {
  try {
    if (config.ADMIN_EMAIL && config.ADMIN_PASSWORD) await bootstrapAdmin(config.ADMIN_EMAIL, config.ADMIN_PASSWORD);
    console.info(JSON.stringify({ level: "info", event: "api_started", port: config.PORT, environment: config.NODE_ENV }));
  } catch (error) {
    console.error(JSON.stringify({ level: "error", event: "bootstrap_failed", message: error instanceof Error ? error.message : "Unknown error" }));
    server.close(() => process.exit(1));
  }
});

async function shutdown(signal: string) {
  console.info(JSON.stringify({ level: "info", event: "shutdown", signal }));
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
