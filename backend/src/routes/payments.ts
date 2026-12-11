import { Router } from "express";
import { createHash } from "node:crypto";
import { Prisma, Role } from "../generated/prisma/client.js";
import { prisma } from "../lib/prisma.js";
import { newReceiptNumber } from "../lib/security.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { z } from "zod";

export const paymentsRouter = Router();
const createPaymentSchema = z.object({
  studentId: z.string().min(1), amountCents: z.number().int().positive().max(2_000_000_000), currency: z.string().regex(/^[A-Z]{3}$/).default("USD"),
  method: z.enum(["CASH", "BANK_TRANSFER", "MOBILE_MONEY", "CARD", "OTHER"]), reference: z.string().trim().max(120).optional(),
  receivedAt: z.iso.datetime().optional(), note: z.string().trim().max(500).optional(),
  allocations: z.array(z.object({ invoiceId: z.string().min(1), amountCents: z.number().int().positive().max(2_000_000_000) })).min(1).max(40)
}).refine(x => x.allocations.reduce((sum, row) => sum + row.amountCents, 0) === x.amountCents, { path: ["allocations"], message: "Allocation amounts must add up to the payment amount." });

paymentsRouter.use(requireAuth);
paymentsRouter.get("/", requireRole(Role.FINANCE_ADMIN, Role.REGISTRAR, Role.STUDENT), async (req, res, next) => {
  try {
    const studentId = req.auth!.role === Role.STUDENT ? req.auth!.studentId : req.query.studentId?.toString();
    if (req.auth!.role === Role.STUDENT && !studentId) return res.status(404).json({ error: "This account is not linked to a student record." });
    const payments = await prisma.payment.findMany({
      where: { ...(studentId ? { studentId } : {}), ...(req.query.status === "POSTED" || req.query.status === "REVERSED" ? { status: req.query.status } : {}) },
      include: { allocations: { include: { invoice: { select: { id: true, invoiceNumber: true } } } }, ...(req.auth!.role === Role.STUDENT ? {} : { student: { select: { id: true, studentNumber: true, firstName: true, lastName: true } } }) },
      orderBy: { receivedAt: "desc" }, take: 500
    });
    return res.json({ payments });
  } catch (error) { return next(error); }
});

paymentsRouter.post("/", requireRole(Role.FINANCE_ADMIN, Role.REGISTRAR), async (req, res, next) => {
  let key: string | undefined;
  let requestHash: string | undefined;
  try {
    key = req.get("idempotency-key");
    if (!key || key.length > 120 || key.length < 12) return res.status(400).json({ error: "Send an Idempotency-Key header of 12 to 120 characters." });
    const input = createPaymentSchema.parse(req.body);
    if (input.receivedAt && new Date(input.receivedAt).getTime() > Date.now()) return res.status(400).json({ error: "A payment cannot be recorded with a future received time." });
    requestHash = createHash("sha256").update(JSON.stringify({
      studentId: input.studentId, amountCents: input.amountCents, currency: input.currency, method: input.method,
      reference: input.reference ?? null, receivedAt: input.receivedAt ?? null, note: input.note ?? null,
      allocations: [...input.allocations].sort((a, b) => a.invoiceId.localeCompare(b.invoiceId))
    })).digest("hex");
    const existing = await prisma.payment.findUnique({ where: { idempotencyKey: key }, include: { allocations: true } });
    if (existing) return existing.requestHash === requestHash
      ? res.status(200).json({ payment: existing, replayed: true })
      : res.status(409).json({ error: "This idempotency key was already used with a different payment request." });
    const invoiceIds = input.allocations.map(a => a.invoiceId);
    if (new Set(invoiceIds).size !== invoiceIds.length) return res.status(400).json({ error: "Each invoice can appear only once in an allocation." });

    const payment = await retrySerialization(async () => prisma.$transaction(async tx => {
      const student = await tx.student.findUnique({ where: { id: input.studentId, isActive: true } });
      if (!student) throw Object.assign(new Error("An active student with that ID was not found."), { statusCode: 404 });
      const invoices = await tx.invoice.findMany({
        where: { id: { in: invoiceIds }, studentId: student.id, status: "ISSUED" },
        include: { allocations: { where: { payment: { status: "POSTED" } } } }
      });
      if (invoices.length !== invoiceIds.length) throw Object.assign(new Error("Every allocation must target an issued invoice belonging to this student."), { statusCode: 400 });
      for (const allocation of input.allocations) {
        const invoice = invoices.find(item => item.id === allocation.invoiceId)!;
        if (invoice.currency !== input.currency) throw Object.assign(new Error("Payment and invoice currencies must match."), { statusCode: 400 });
        const paid = invoice.allocations.reduce((sum, item) => sum + item.amountCents, 0);
        if (paid + allocation.amountCents > invoice.totalCents) throw Object.assign(new Error(`Allocation exceeds the remaining amount on ${invoice.invoiceNumber}.`), { statusCode: 409 });
      }
      const created = await tx.payment.create({
        data: {
          receiptNumber: newReceiptNumber(), idempotencyKey: key!, requestHash: requestHash!, studentId: student.id, amountCents: input.amountCents, currency: input.currency,
          method: input.method, reference: input.reference, note: input.note, receivedAt: input.receivedAt ? new Date(input.receivedAt) : new Date(), recordedById: req.auth!.userId,
          allocations: { create: input.allocations }
        },
        include: { allocations: { include: { invoice: { select: { invoiceNumber: true } } } } }
      });
      await tx.auditEvent.create({ data: { actorId: req.auth!.userId, requestId: req.requestId, action: "payment.recorded", entityType: "Payment", entityId: created.id, details: { receiptNumber: created.receiptNumber, studentId: student.id, amountCents: created.amountCents, currency: created.currency, allocationCount: input.allocations.length } } });
      return created;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 10000 }));
    return res.status(201).json({ payment });
  } catch (error) {
    if (key && error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      try {
        const existing = await prisma.payment.findUnique({ where: { idempotencyKey: key }, include: { allocations: true } });
        if (existing) return existing.requestHash === requestHash
          ? res.status(200).json({ payment: existing, replayed: true })
          : res.status(409).json({ error: "This idempotency key was already used with a different payment request." });
      } catch (lookupError) { return next(lookupError); }
    }
    return next(error);
  }
});

paymentsRouter.post("/:id/reverse", requireRole(Role.FINANCE_ADMIN), async (req, res, next) => {
  try {
    const { reason } = z.object({ reason: z.string().trim().min(8).max(500) }).parse(req.body);
    const payment = await prisma.$transaction(async tx => {
      const current = await tx.payment.findUnique({ where: { id: req.params.id } });
      if (!current) throw Object.assign(new Error("Payment not found."), { statusCode: 404 });
      if (current.status !== "POSTED") throw Object.assign(new Error("Only a posted payment can be reversed."), { statusCode: 409 });
      const updated = await tx.payment.update({ where: { id: current.id }, data: { status: "REVERSED", reversedAt: new Date(), reversedById: req.auth!.userId, reversalReason: reason } });
      await tx.auditEvent.create({ data: { actorId: req.auth!.userId, requestId: req.requestId, action: "payment.reversed", entityType: "Payment", entityId: current.id, details: { receiptNumber: current.receiptNumber, reason } } });
      return updated;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return res.json({ payment });
  } catch (error) { return next(error); }
});

async function retrySerialization<T>(operation: () => Promise<T>, attempts = 3): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try { return await operation(); }
    catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2034" || attempt >= attempts) throw error;
      await new Promise(resolve => setTimeout(resolve, attempt * 30));
    }
  }
}
