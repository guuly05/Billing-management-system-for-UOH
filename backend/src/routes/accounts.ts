import argon2 from "argon2";
import { Router } from "express";
import { Role } from "../generated/prisma/client.js";
import { prisma } from "../lib/prisma.js";
import { normalizeEmail } from "../lib/security.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { z } from "zod";

export const accountsRouter = Router();
const accountSchema = z.object({ email: z.email().max(254), role: z.enum(["REGISTRAR", "STUDENT"]), studentId: z.string().optional(), temporaryPassword: z.string().min(16).max(200) }).superRefine((x, ctx) => {
  if (x.role === "STUDENT" && !x.studentId) ctx.addIssue({ code: "custom", message: "A student account must be linked to a student record.", path: ["studentId"] });
  if (x.role === "REGISTRAR" && x.studentId) ctx.addIssue({ code: "custom", message: "Registrar accounts cannot be linked to a student record.", path: ["studentId"] });
});

accountsRouter.use(requireAuth, requireRole(Role.FINANCE_ADMIN));
accountsRouter.post("/", async (req, res, next) => {
  try {
    const input = accountSchema.parse(req.body);
    const email = normalizeEmail(input.email);
    const passwordHash = await argon2.hash(input.temporaryPassword, { type: argon2.argon2id });
    const user = await prisma.$transaction(async tx => {
      if (input.role === "STUDENT") {
        const student = await tx.student.findUnique({ where: { id: input.studentId! } });
        if (!student || !student.isActive || student.userId) throw Object.assign(new Error("Student must exist, be active, and have no linked account."), { statusCode: 409 });
      }
      const created = await tx.user.create({ data: { email, role: input.role, passwordHash, mustChangePassword: true, ...(input.role === "STUDENT" ? { student: { connect: { id: input.studentId! } } } : {}) }, select: { id: true, email: true, role: true, mustChangePassword: true } });
      await tx.auditEvent.create({ data: { actorId: req.auth!.userId, requestId: req.requestId, action: "account.created", entityType: "User", entityId: created.id, details: { email: created.email, role: created.role, studentId: input.studentId ?? null } } });
      return created;
    });
    return res.status(201).json({ user, notice: "Give the temporary password to the account holder through an approved channel. They must change it at first sign-in." });
  } catch (error) { return next(error); }
});
