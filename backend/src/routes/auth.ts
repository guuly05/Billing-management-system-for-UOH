import { randomUUID } from "node:crypto";
import { Router } from "express";
import rateLimit from "express-rate-limit";
import argon2 from "argon2";
import { z } from "zod";
import { config } from "../config.js";
import { prisma } from "../lib/prisma.js";
import { hashToken, newSessionToken, normalizeEmail, SESSION_COOKIE } from "../lib/security.js";
import { cookieOptions, requireAuth } from "../middleware/auth.js";

export const authRouter = Router();
const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 8, standardHeaders: "draft-8", legacyHeaders: false, message: { error: "Too many sign-in attempts. Wait and try again." } });
const loginSchema = z.object({ email: z.email().max(254), password: z.string().min(1).max(200) });
const changePasswordSchema = z.object({ currentPassword: z.string().min(1).max(200), newPassword: z.string().min(14).max(200) });

authRouter.post("/login", loginLimiter, async (req, res, next) => {
  try {
    const body = loginSchema.parse(req.body);
    const user = await prisma.user.findUnique({ where: { email: normalizeEmail(body.email) }, include: { student: { select: { id: true } } } });
    const valid = user?.isActive ? await argon2.verify(user.passwordHash, body.password).catch(() => false) : false;
    if (!user || !valid) return res.status(401).json({ error: "Email or password is incorrect." });

    const rawToken = newSessionToken();
    const expiresAt = new Date(Date.now() + config.SESSION_TTL_HOURS * 60 * 60 * 1000);
    await prisma.session.create({ data: { tokenHash: hashToken(rawToken), userId: user.id, expiresAt } });
    res.cookie(SESSION_COOKIE, rawToken, { ...cookieOptions(), expires: expiresAt });
    return res.json({ user: { id: user.id, email: user.email, role: user.role, studentId: user.student?.id ?? null, mustChangePassword: user.mustChangePassword }, expiresAt });
  } catch (error) { return next(error); }
});

authRouter.post("/logout", requireAuth, async (req, res, next) => {
  try {
    if (req.sessionId) await prisma.session.deleteMany({ where: { id: req.sessionId } });
    res.clearCookie(SESSION_COOKIE, cookieOptions());
    return res.status(204).end();
  } catch (error) { return next(error); }
});

authRouter.get("/me", requireAuth, async (req, res) => {
  return res.json({ user: { id: req.auth!.userId, email: req.auth!.email, role: req.auth!.role, studentId: req.auth!.studentId, mustChangePassword: req.auth!.mustChangePassword } });
});

authRouter.post("/change-password", requireAuth, async (req, res, next) => {
  try {
    const body = changePasswordSchema.parse(req.body);
    const user = await prisma.user.findUniqueOrThrow({ where: { id: req.auth!.userId } });
    if (!(await argon2.verify(user.passwordHash, body.currentPassword))) return res.status(400).json({ error: "Current password is incorrect." });
    const passwordHash = await argon2.hash(body.newPassword, { type: argon2.argon2id });
    await prisma.$transaction([
      prisma.user.update({ where: { id: user.id }, data: { passwordHash, mustChangePassword: false } }),
      prisma.session.deleteMany({ where: { userId: user.id } })
    ]);
    res.clearCookie(SESSION_COOKIE, cookieOptions());
    return res.status(204).end();
  } catch (error) { return next(error); }
});

export async function bootstrapAdmin(email: string, password: string) {
  const normalized = normalizeEmail(email);
  const existing = await prisma.user.findUnique({ where: { email: normalized } });
  if (existing) return;
  const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
  await prisma.user.create({ data: { email: normalized, passwordHash, role: "FINANCE_ADMIN", mustChangePassword: true } });
  console.info(JSON.stringify({ level: "info", event: "bootstrap_admin_created", email: normalized, eventId: randomUUID() }));
}
