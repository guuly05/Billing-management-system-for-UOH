import { randomBytes } from "node:crypto";
import { Router } from "express";
import { InvoiceStatus, Role, TermStatus } from "../generated/prisma/client.js";
import { prisma } from "../lib/prisma.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { z } from "zod";

export const invoicesRouter = Router();
const lineSchema = z.object({ description: z.string().trim().min(1).max(240), quantity: z.number().int().min(1).max(1000), unitAmountCents: z.number().int().positive().max(2_000_000_000) });
const createInvoiceSchema = z.object({ studentId: z.string().min(1), termId: z.string().min(1), dueAt: z.iso.date(), lines: z.array(lineSchema).min(1).max(40) });
const invoiceNumber = () => `UOH-INV-${new Date().getUTCFullYear()}-${randomBytes(5).toString("hex").toUpperCase()}`;

invoicesRouter.use(requireAuth);
invoicesRouter.get("/", requireRole(Role.FINANCE_ADMIN, Role.REGISTRAR, Role.STUDENT), async (req, res, next) => {
  try {
    const studentId = req.auth!.role === Role.STUDENT ? req.auth!.studentId : req.query.studentId?.toString();
    if (req.auth!.role === Role.STUDENT && !studentId) return res.status(404).json({ error: "This account is not linked to a student record." });
    const invoices = await prisma.invoice.findMany({
      where: { ...(studentId ? { studentId } : {}), ...(req.query.termId ? { termId: req.query.termId.toString() } : {}) },
      include: { lines: true, term: { select: { code: true, name: true } }, allocations: { where: { payment: { status: "POSTED" } }, select: { amountCents: true } }, ...(req.auth!.role === Role.STUDENT ? {} : { student: { select: { id: true, studentNumber: true, firstName: true, lastName: true } } }) },
      orderBy: [{ dueAt: "desc" }, { createdAt: "desc" }], take: 500
    });
    return res.json({ invoices: invoices.map(({ allocations, ...invoice }) => ({ ...invoice, paidCents: allocations.reduce((sum, item) => sum + item.amountCents, 0) })) });
  } catch (error) { return next(error); }
});

invoicesRouter.post("/", requireRole(Role.FINANCE_ADMIN, Role.REGISTRAR), async (req, res, next) => {
  try {
    const input = createInvoiceSchema.parse(req.body);
    const lineData = input.lines.map(line => ({ ...line, lineTotalCents: line.quantity * line.unitAmountCents }));
    const totalCents = lineData.reduce((sum, line) => sum + line.lineTotalCents, 0);
    if (!Number.isSafeInteger(totalCents) || totalCents > 2_000_000_000) return res.status(400).json({ error: "Invoice total exceeds the supported limit." });
    const invoice = await prisma.$transaction(async tx => {
      const [student, term] = await Promise.all([
        tx.student.findUnique({ where: { id: input.studentId, isActive: true } }),
        tx.academicTerm.findUnique({ where: { id: input.termId } })
      ]);
      if (!student) throw Object.assign(new Error("An active student with that ID was not found."), { statusCode: 404 });
      if (!term || term.status !== TermStatus.OPEN) throw Object.assign(new Error("Choose an open academic term."), { statusCode: 400 });
      const created = await tx.invoice.create({
        data: {
          invoiceNumber: invoiceNumber(), studentId: student.id, termId: term.id, currency: "USD", totalCents,
          dueAt: new Date(`${input.dueAt}T00:00:00.000Z`), status: InvoiceStatus.ISSUED, issuedAt: new Date(), createdById: req.auth!.userId,
          lines: { create: lineData }
        }, include: { lines: true }
      });
      await tx.auditEvent.create({ data: { actorId: req.auth!.userId, requestId: req.requestId, action: "invoice.issued", entityType: "Invoice", entityId: created.id, details: { invoiceNumber: created.invoiceNumber, studentId: created.studentId, termId: created.termId, totalCents } } });
      return created;
    });
    return res.status(201).json({ invoice, notice: "Invoice issued. Changes should be recorded as a void or adjustment, not by editing its lines." });
  } catch (error) { return next(error); }
});

invoicesRouter.post("/:id/void", requireRole(Role.FINANCE_ADMIN), async (req, res, next) => {
  try {
    const { reason } = z.object({ reason: z.string().trim().min(8).max(500) }).parse(req.body);
    const invoice = await prisma.$transaction(async tx => {
      const current = await tx.invoice.findUnique({ where: { id: req.params.id }, include: { allocations: { where: { payment: { status: "POSTED" } } } } });
      if (!current) throw Object.assign(new Error("Invoice not found."), { statusCode: 404 });
      if (current.status !== InvoiceStatus.ISSUED) throw Object.assign(new Error("Only an issued invoice can be voided."), { statusCode: 409 });
      if (current.allocations.length) throw Object.assign(new Error("Reverse or reallocate recorded payments before voiding this invoice."), { statusCode: 409 });
      const updated = await tx.invoice.update({ where: { id: current.id }, data: { status: InvoiceStatus.VOID, voidedAt: new Date(), voidReason: reason } });
      await tx.auditEvent.create({ data: { actorId: req.auth!.userId, requestId: req.requestId, action: "invoice.voided", entityType: "Invoice", entityId: current.id, details: { invoiceNumber: current.invoiceNumber, reason } } });
      return updated;
    }, { isolationLevel: "Serializable" });
    return res.json({ invoice });
  } catch (error) { return next(error); }
});
