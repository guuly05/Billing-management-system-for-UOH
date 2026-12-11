import { Router } from "express";
import { Role } from "../generated/prisma/client.js";
import { prisma } from "../lib/prisma.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { z } from "zod";

export const termsRouter = Router();
const termSchema = z.object({ code: z.string().trim().min(1).max(40), name: z.string().trim().min(1).max(120), startsOn: z.iso.date(), endsOn: z.iso.date() }).refine(x => x.endsOn >= x.startsOn, { path: ["endsOn"], message: "End date must be on or after the start date." });
termsRouter.use(requireAuth);
termsRouter.get("/", requireRole(Role.FINANCE_ADMIN, Role.REGISTRAR, Role.STUDENT), async (_req, res, next) => {
  try { return res.json({ terms: await prisma.academicTerm.findMany({ orderBy: { startsOn: "desc" } }) }); }
  catch (error) { return next(error); }
});
termsRouter.post("/", requireRole(Role.FINANCE_ADMIN, Role.REGISTRAR), async (req, res, next) => {
  try {
    const data = termSchema.parse(req.body);
    const term = await prisma.$transaction(async tx => {
      const created = await tx.academicTerm.create({ data: { ...data, startsOn: new Date(`${data.startsOn}T00:00:00.000Z`), endsOn: new Date(`${data.endsOn}T00:00:00.000Z`) } });
      await tx.auditEvent.create({ data: { actorId: req.auth!.userId, requestId: req.requestId, action: "term.created", entityType: "AcademicTerm", entityId: created.id, details: { code: created.code } } });
      return created;
    });
    return res.status(201).json({ term });
  } catch (error) { return next(error); }
});

termsRouter.patch("/:id/status", requireRole(Role.FINANCE_ADMIN, Role.REGISTRAR), async (req, res, next) => {
  try {
    const { status } = z.object({ status: z.enum(["OPEN", "CLOSED"]) }).parse(req.body);
    const term = await prisma.$transaction(async tx => {
      const current = await tx.academicTerm.findUnique({ where: { id: req.params.id } });
      if (!current) throw Object.assign(new Error("Academic term not found."), { statusCode: 404 });
      if (current.status === "CLOSED" || (current.status === "OPEN" && status === "OPEN")) {
        throw Object.assign(new Error("Terms can move from planned to open or from planned/open to closed. A closed term cannot be reopened."), { statusCode: 409 });
      }
      const updated = await tx.academicTerm.update({ where: { id: current.id }, data: { status } });
      await tx.auditEvent.create({ data: { actorId: req.auth!.userId, requestId: req.requestId, action: "term.status_changed", entityType: "AcademicTerm", entityId: current.id, details: { from: current.status, to: status } } });
      return updated;
    });
    return res.json({ term });
  } catch (error) { return next(error); }
});
