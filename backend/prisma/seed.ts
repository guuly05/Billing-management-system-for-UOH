import "dotenv/config";
import argon2 from "argon2";
import { prisma } from "../src/lib/prisma.js";
import { normalizeEmail } from "../src/lib/security.js";

// Local preview accounts only. Do not use these passwords outside this demo.
const adminDemo = { email: "finance.admin@uoh.demo", password: "UohDemoAdmin2026!", role: "FINANCE_ADMIN" as const };
const registrarDemo = { email: "registrar@uoh.demo", password: "UohDemoRegistrar2026!", role: "REGISTRAR" as const };

async function ensureUser(email: string, password: string, role: "FINANCE_ADMIN" | "REGISTRAR" | "STUDENT", studentId?: string) {
  const normalized = normalizeEmail(email);
  const existing = await prisma.user.findUnique({ where: { email: normalized } });
  if (existing) return existing;
  return prisma.user.create({
    data: {
      email: normalized,
      passwordHash: await argon2.hash(password, { type: argon2.argon2id }),
      role,
      mustChangePassword: false,
      ...(studentId ? { student: { connect: { id: studentId } } } : {})
    }
  });
}

type StudentSeed = {
  studentNumber: string; firstName: string; lastName: string; email: string;
  programme: string; cohort: string; password?: string;
};

const studentRows: StudentSeed[] = [
  { studentNumber: "UOH-2026-001", firstName: "Amira", lastName: "Hassan", email: "amira.student@uoh.demo", programme: "Business Administration", cohort: "2026", password: "UohDemoAmira2026!" },
  { studentNumber: "UOH-2026-014", firstName: "Yusuf", lastName: "Ali", email: "yusuf.student@uoh.demo", programme: "Computer Science", cohort: "2026", password: "UohDemoYusuf2026!" },
  { studentNumber: "UOH-2026-022", firstName: "Halima", lastName: "Mohamed", email: "halima.mohamed@uoh.demo", programme: "Public Health", cohort: "2026" },
  { studentNumber: "UOH-2026-031", firstName: "Abdirahman", lastName: "Farah", email: "abdirahman.farah@uoh.demo", programme: "Civil Engineering", cohort: "2025" },
  { studentNumber: "UOH-2026-045", firstName: "Sagal", lastName: "Ibrahim", email: "sagal.ibrahim@uoh.demo", programme: "Economics", cohort: "2026" },
  { studentNumber: "UOH-2026-052", firstName: "Mohamed", lastName: "Jama", email: "mohamed.jama@uoh.demo", programme: "Medicine", cohort: "2024" },
  { studentNumber: "UOH-2026-063", firstName: "Khadija", lastName: "Osman", email: "khadija.osman@uoh.demo", programme: "Education", cohort: "2025" },
  { studentNumber: "UOH-2026-071", firstName: "Ahmed", lastName: "Warsame", email: "ahmed.warsame@uoh.demo", programme: "Computer Science", cohort: "2026" },
  { studentNumber: "UOH-2026-084", firstName: "Faduma", lastName: "Abdi", email: "faduma.abdi@uoh.demo", programme: "Law", cohort: "2026" },
  { studentNumber: "UOH-2026-092", firstName: "Omar", lastName: "Duale", email: "omar.duale@uoh.demo", programme: "Architecture", cohort: "2025" },
  { studentNumber: "UOH-2026-108", firstName: "Hibo", lastName: "Ahmed", email: "hibo.ahmed@uoh.demo", programme: "Nursing", cohort: "2026" },
  { studentNumber: "UOH-2026-119", firstName: "Mohamud", lastName: "Muse", email: "mohamud.muse@uoh.demo", programme: "Accounting", cohort: "2025" }
];

type InvoiceSeed = {
  invoiceNumber: string; studentNumber: string; dueAt: string;
  lines: { description: string; amount: number }[];
};
type PaymentSeed = {
  receiptNumber: string; key: string; studentNumber: string; invoiceNumber: string;
  amountCents: number; method: "CASH" | "BANK_TRANSFER" | "MOBILE_MONEY" | "CARD" | "OTHER";
  reference: string; receivedAt: string;
};

// All amounts are in USD cents.
const invoiceSpecs: InvoiceSeed[] = [
  { invoiceNumber: "UOH-DEMO-INV-001", studentNumber: "UOH-2026-001", dueAt: "2026-12-20", lines: [{ description: "Tuition — Fall 2026", amount: 125000 }, { description: "Registration fee", amount: 5000 }] },
  { invoiceNumber: "UOH-DEMO-INV-002", studentNumber: "UOH-2026-014", dueAt: "2026-12-20", lines: [{ description: "Tuition — Fall 2026", amount: 125000 }, { description: "Registration fee", amount: 5000 }] },
  { invoiceNumber: "UOH-DEMO-INV-003", studentNumber: "UOH-2026-022", dueAt: "2026-12-20", lines: [{ description: "Tuition — Fall 2026", amount: 110000 }, { description: "Lab fee", amount: 5000 }] },
  { invoiceNumber: "UOH-DEMO-INV-004", studentNumber: "UOH-2026-031", dueAt: "2026-12-20", lines: [{ description: "Tuition — Fall 2026", amount: 132000 }, { description: "Field practical fee", amount: 8000 }] },
  { invoiceNumber: "UOH-DEMO-INV-005", studentNumber: "UOH-2026-045", dueAt: "2026-12-20", lines: [{ description: "Tuition — Fall 2026", amount: 100000 }, { description: "Registration fee", amount: 5000 }] },
  { invoiceNumber: "UOH-DEMO-INV-006", studentNumber: "UOH-2026-052", dueAt: "2026-12-20", lines: [{ description: "Tuition — Fall 2026", amount: 172000 }, { description: "Clinical skills lab", amount: 8000 }] },
  { invoiceNumber: "UOH-DEMO-INV-007", studentNumber: "UOH-2026-063", dueAt: "2026-12-20", lines: [{ description: "Tuition — Fall 2026", amount: 90000 }, { description: "Teaching practice fee", amount: 5000 }] },
  { invoiceNumber: "UOH-DEMO-INV-008", studentNumber: "UOH-2026-071", dueAt: "2027-01-15", lines: [{ description: "Tuition — Fall 2026", amount: 120000 }, { description: "Computing lab fee", amount: 5000 }] },
  { invoiceNumber: "UOH-DEMO-INV-009", studentNumber: "UOH-2026-084", dueAt: "2027-01-15", lines: [{ description: "Tuition — Fall 2026", amount: 105000 }, { description: "Moot court fee", amount: 5000 }] },
  { invoiceNumber: "UOH-DEMO-INV-010", studentNumber: "UOH-2026-092", dueAt: "2027-01-15", lines: [{ description: "Tuition — Fall 2026", amount: 142000 }, { description: "Studio materials", amount: 8000 }] },
  { invoiceNumber: "UOH-DEMO-INV-011", studentNumber: "UOH-2026-108", dueAt: "2027-01-15", lines: [{ description: "Tuition — Fall 2026", amount: 93000 }, { description: "Clinical uniform fee", amount: 5000 }] },
  { invoiceNumber: "UOH-DEMO-INV-012", studentNumber: "UOH-2026-119", dueAt: "2026-12-20", lines: [{ description: "Tuition — Fall 2026", amount: 115000 }, { description: "Registration fee", amount: 5000 }] }
];

const paymentSpecs: PaymentSeed[] = [
  { receiptNumber: "UOH-DEMO-RCPT-001", key: "uoh-demo-payment-yusuf-2026-01", studentNumber: "UOH-2026-014", invoiceNumber: "UOH-DEMO-INV-002", amountCents: 50000, method: "MOBILE_MONEY", reference: "DEMO-MM-001", receivedAt: "2026-11-28T10:00:00.000Z" },
  { receiptNumber: "UOH-DEMO-RCPT-002", key: "uoh-demo-payment-amira-2026-01", studentNumber: "UOH-2026-001", invoiceNumber: "UOH-DEMO-INV-001", amountCents: 70000, method: "BANK_TRANSFER", reference: "EDB-TRX-88412", receivedAt: "2026-12-03T09:15:00.000Z" },
  { receiptNumber: "UOH-DEMO-RCPT-003", key: "uoh-demo-payment-halima-2026-01", studentNumber: "UOH-2026-022", invoiceNumber: "UOH-DEMO-INV-003", amountCents: 115000, method: "BANK_TRANSFER", reference: "DHS-TRX-55120", receivedAt: "2026-12-05T11:30:00.000Z" },
  { receiptNumber: "UOH-DEMO-RCPT-004", key: "uoh-demo-payment-abdirahman-2026-01", studentNumber: "UOH-2026-031", invoiceNumber: "UOH-DEMO-INV-004", amountCents: 40000, method: "MOBILE_MONEY", reference: "ZAAD-772190", receivedAt: "2026-12-08T14:20:00.000Z" },
  { receiptNumber: "UOH-DEMO-RCPT-005", key: "uoh-demo-payment-mohamed-2026-01", studentNumber: "UOH-2026-052", invoiceNumber: "UOH-DEMO-INV-006", amountCents: 90000, method: "CARD", reference: "VISA-4412", receivedAt: "2026-12-12T16:05:00.000Z" },
  { receiptNumber: "UOH-DEMO-RCPT-006", key: "uoh-demo-payment-khadija-2026-01", studentNumber: "UOH-2026-063", invoiceNumber: "UOH-DEMO-INV-007", amountCents: 95000, method: "CASH", reference: "CASH-REC-091", receivedAt: "2026-12-14T10:45:00.000Z" },
  { receiptNumber: "UOH-DEMO-RCPT-007", key: "uoh-demo-payment-ahmed-2026-01", studentNumber: "UOH-2026-071", invoiceNumber: "UOH-DEMO-INV-008", amountCents: 30000, method: "MOBILE_MONEY", reference: "EVC-330918", receivedAt: "2026-12-16T12:10:00.000Z" },
  { receiptNumber: "UOH-DEMO-RCPT-008", key: "uoh-demo-payment-omar-2026-01", studentNumber: "UOH-2026-092", invoiceNumber: "UOH-DEMO-INV-010", amountCents: 75000, method: "BANK_TRANSFER", reference: "SALAAM-20471", receivedAt: "2026-12-18T09:40:00.000Z" },
  { receiptNumber: "UOH-DEMO-RCPT-009", key: "uoh-demo-payment-hibo-2026-01", studentNumber: "UOH-2026-108", invoiceNumber: "UOH-DEMO-INV-011", amountCents: 98000, method: "MOBILE_MONEY", reference: "ZAAD-661054", receivedAt: "2026-12-19T15:25:00.000Z" },
  { receiptNumber: "UOH-DEMO-RCPT-010", key: "uoh-demo-payment-mohamud-2026-01", studentNumber: "UOH-2026-119", invoiceNumber: "UOH-DEMO-INV-012", amountCents: 20000, method: "CASH", reference: "CASH-REC-107", receivedAt: "2026-12-21T13:00:00.000Z" }
];

async function main() {
  const admin = await ensureUser(adminDemo.email, adminDemo.password, adminDemo.role);
  await ensureUser(registrarDemo.email, registrarDemo.password, registrarDemo.role);

  const studentsByNumber = new Map<string, { id: string }>();
  for (const row of studentRows) {
    const student = await prisma.student.upsert({
      where: { studentNumber: row.studentNumber },
      create: { studentNumber: row.studentNumber, firstName: row.firstName, lastName: row.lastName, email: row.email, programme: row.programme, cohort: row.cohort },
      update: { firstName: row.firstName, lastName: row.lastName, email: row.email, programme: row.programme, cohort: row.cohort }
    });
    if (row.password) {
      const user = await ensureUser(row.email, row.password, "STUDENT", student.id);
      if (student.userId !== user.id) await prisma.student.update({ where: { id: student.id }, data: { userId: user.id } });
    }
    studentsByNumber.set(row.studentNumber, student);
  }

  const term = await prisma.academicTerm.upsert({
    where: { code: "2026-FALL-DEMO" },
    create: { code: "2026-FALL-DEMO", name: "Fall Semester 2026 (Demo)", startsOn: new Date("2026-09-01T00:00:00.000Z"), endsOn: new Date("2027-01-15T00:00:00.000Z"), status: "OPEN" },
    update: { status: "OPEN" }
  });

  const invoicesByNumber = new Map<string, { id: string }>();
  for (const spec of invoiceSpecs) {
    const student = studentsByNumber.get(spec.studentNumber);
    if (!student) throw new Error(`Missing student ${spec.studentNumber}`);
    let invoice = await prisma.invoice.findUnique({ where: { invoiceNumber: spec.invoiceNumber } });
    if (!invoice) {
      const totalCents = spec.lines.reduce((sum, line) => sum + line.amount, 0);
      invoice = await prisma.invoice.create({
        data: {
          invoiceNumber: spec.invoiceNumber,
          studentId: student.id,
          termId: term.id,
          totalCents,
          dueAt: new Date(`${spec.dueAt}T00:00:00.000Z`),
          status: "ISSUED",
          issuedAt: new Date("2026-11-15T09:00:00.000Z"),
          createdById: admin.id,
          lines: { create: spec.lines.map(line => ({ description: line.description, quantity: 1, unitAmountCents: line.amount, lineTotalCents: line.amount })) }
        }
      });
    }
    invoicesByNumber.set(spec.invoiceNumber, invoice);
  }

  for (const spec of paymentSpecs) {
    if (await prisma.payment.findUnique({ where: { idempotencyKey: spec.key } })) continue;
    const student = studentsByNumber.get(spec.studentNumber);
    const invoice = invoicesByNumber.get(spec.invoiceNumber);
    if (!student || !invoice) throw new Error(`Missing payment target for ${spec.receiptNumber}`);
    await prisma.payment.create({
      data: {
        receiptNumber: spec.receiptNumber,
        idempotencyKey: spec.key,
        requestHash: "a".repeat(64),
        studentId: student.id,
        amountCents: spec.amountCents,
        currency: "USD",
        method: spec.method,
        reference: spec.reference,
        receivedAt: new Date(spec.receivedAt),
        recordedById: admin.id,
        allocations: { create: [{ invoiceId: invoice.id, amountCents: spec.amountCents }] }
      }
    });
  }

  console.info(`Demo seed ready. ${studentRows.length} students, ${invoiceSpecs.length} invoices, ${paymentSpecs.length} payments. Accounts: finance admin, registrar, and two linked student profiles.`);
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
}).finally(async () => prisma.$disconnect());
