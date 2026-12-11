import "dotenv/config";
import argon2 from "argon2";
import { prisma } from "../src/lib/prisma.js";
import { normalizeEmail } from "../src/lib/security.js";

// Local preview accounts only. Do not use these passwords outside this demo.
const demoUsers = [
  { email: "finance.admin@uoh.demo", password: "UohDemoAdmin2026!", role: "FINANCE_ADMIN" as const },
  { email: "registrar@uoh.demo", password: "UohDemoRegistrar2026!", role: "REGISTRAR" as const },
];
const adminDemo = demoUsers[0]!;
const registrarDemo = demoUsers[1]!;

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

async function main() {
  const admin = await ensureUser(adminDemo.email, adminDemo.password, "FINANCE_ADMIN");
  await ensureUser(registrarDemo.email, registrarDemo.password, "REGISTRAR");

  const studentRows = [
    { studentNumber: "UOH-2026-001", firstName: "Amira", lastName: "Hassan", email: "amira.student@uoh.demo", programme: "Business Administration", cohort: "2026" },
    { studentNumber: "UOH-2026-014", firstName: "Yusuf", lastName: "Ali", email: "yusuf.student@uoh.demo", programme: "Computer Science", cohort: "2026" },
  ];
  const students = [];
  for (const [index, row] of studentRows.entries()) {
    const student = await prisma.student.upsert({
      where: { studentNumber: row.studentNumber },
      create: row,
      update: { firstName: row.firstName, lastName: row.lastName, email: row.email, programme: row.programme, cohort: row.cohort }
    });
    const user = await ensureUser(row.email, index === 0 ? "UohDemoAmira2026!" : "UohDemoYusuf2026!", "STUDENT", student.id);
    if (student.userId !== user.id) await prisma.student.update({ where: { id: student.id }, data: { userId: user.id } });
    students.push(student);
  }
  const [amira, yusuf] = students;
  if (!amira || !yusuf) throw new Error("Demo student seed records were not created.");

  const term = await prisma.academicTerm.upsert({
    where: { code: "2026-FALL-DEMO" },
    create: { code: "2026-FALL-DEMO", name: "Fall Semester 2026 (Demo)", startsOn: new Date("2026-09-01T00:00:00.000Z"), endsOn: new Date("2027-01-15T00:00:00.000Z"), status: "OPEN" },
    update: { status: "OPEN" }
  });

  const invoiceSpecs = [
    { invoiceNumber: "UOH-DEMO-INV-001", student: amira, dueAt: "2026-12-20", lines: [{ description: "Tuition — Fall 2026", amount: 125000 }, { description: "Registration fee", amount: 5000 }] },
    { invoiceNumber: "UOH-DEMO-INV-002", student: yusuf, dueAt: "2026-12-20", lines: [{ description: "Tuition — Fall 2026", amount: 125000 }, { description: "Registration fee", amount: 5000 }] },
  ];
  const invoices = [];
  for (const spec of invoiceSpecs) {
    let invoice = await prisma.invoice.findUnique({ where: { invoiceNumber: spec.invoiceNumber }, include: { lines: true } });
    if (!invoice) {
      const totalCents = spec.lines.reduce((sum, line) => sum + line.amount, 0);
      invoice = await prisma.invoice.create({
        data: {
          invoiceNumber: spec.invoiceNumber,
          studentId: spec.student.id,
          termId: term.id,
          totalCents,
          dueAt: new Date(`${spec.dueAt}T00:00:00.000Z`),
          status: "ISSUED",
          issuedAt: new Date(),
          createdById: admin.id,
          lines: { create: spec.lines.map(line => ({ description: line.description, quantity: 1, unitAmountCents: line.amount, lineTotalCents: line.amount })) }
        }, include: { lines: true }
      });
    }
    invoices.push(invoice);
  }
  const yusufInvoice = invoices[1];
  if (!yusufInvoice) throw new Error("Demo invoice seed record was not created.");

  const paymentKey = "uoh-demo-payment-yusuf-2026-01";
  if (!(await prisma.payment.findUnique({ where: { idempotencyKey: paymentKey } }))) {
    const amountCents = 50000;
    await prisma.payment.create({
      data: {
        receiptNumber: "UOH-DEMO-RCPT-001",
        idempotencyKey: paymentKey,
        requestHash: "demo-seed-payment-yusuf-2026-01",
        studentId: yusuf.id,
        amountCents,
        currency: "USD",
        method: "MOBILE_MONEY",
        reference: "DEMO-MM-001",
        receivedAt: new Date("2026-11-28T10:00:00.000Z"),
        recordedById: admin.id,
        allocations: { create: [{ invoiceId: yusufInvoice.id, amountCents }] }
      }
    });
  }

  console.info("Demo seed ready. Accounts: finance admin, registrar, and two linked student profiles.");
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
}).finally(async () => prisma.$disconnect());
