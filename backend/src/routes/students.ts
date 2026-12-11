import { Router } from "express";
import { z } from "zod";
import { Role } from "../generated/prisma/client.js";
import { prisma } from "../lib/prisma.js";
import { requireAuth, requireRole } from "../middleware/auth.js";

export const studentsRouter = Router();
const studentSchema = z.object({
  studentNumber: z.string().trim().min(1).max(40),
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().min(1).max(100),
  email: z.email().max(254).optional(),
  phone: z.string().trim().max(40).optional(),
  programme: z.string().trim().max(120).optional(),
  cohort: z.string().trim().max(40).optional()
});

studentsRouter.use(requireAuth);
studentsRouter.get("/", requireRole(Role.FINANCE_ADMIN, Role.REGISTRAR), async (_req, res, next) => {
  try { return res.json({ students: await prisma.student.findMany({ where: { isActive: true }, orderBy: [{ lastName: "asc" }, { firstName: "asc" }], take: 500 }) }); }
  catch (error) { return next(error); }
});

studentsRouter.get("/me", requireRole(Role.STUDENT, Role.FINANCE_ADMIN, Role.REGISTRAR), async (req, res, next) => {
  try {
    const studentId = req.auth!.role === Role.STUDENT ? req.auth!.studentId : req.query.studentId?.toString();
    if (!studentId) return res.status(404).json({ error: "This account is not linked to a student record." });
    const student = await prisma.student.findUnique({ where: { id: studentId } });
    return student ? res.json({ student }) : res.status(404).json({ error: "Student record not found." });
  } catch (error) { return next(error); }
});

studentsRouter.post("/", requireRole(Role.FINANCE_ADMIN, Role.REGISTRAR), async (req, res, next) => {
  try {
    const data = studentSchema.parse(req.body);
    const student = await prisma.$transaction(async (tx) => {
      const created = await tx.student.create({ data });
      await tx.auditEvent.create({ data: { actorId: req.auth!.userId, requestId: req.requestId, action: "student.created", entityType: "Student", entityId: created.id, details: { studentNumber: created.studentNumber } } });
      return created;
    });
    return res.status(201).json({ student });
  } catch (error) { return next(error); }
});
