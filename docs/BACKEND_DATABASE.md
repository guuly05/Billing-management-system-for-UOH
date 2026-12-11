# University of Hargeisa Billing Backend

**Status:** API and PostgreSQL backend are connected to the frontend in `index.html` and `app.js`. Local preview includes sign-in, student and staff views, invoice and payment creation, academic terms, and account provisioning.

## What was built

The backend lives in `backend/` and uses Node.js, TypeScript, Express 5, Prisma ORM 7.10.1, and PostgreSQL 17. Docker Compose runs PostgreSQL and the API together. The browser interface in `index.html` loads `app.js`, calls the API with cookie credentials, and renders server-provided billing and student records. Browser local storage stores only the theme preference.

The implementation includes:

- PostgreSQL models and Prisma migrations for accounts, sessions, students, academic terms, invoices, invoice lines, payments, allocations, and audit events.
- Cookie-based sessions with opaque random tokens. Only a SHA-256 token hash is stored in the database.
- Argon2id password hashes, sign-in throttling, temporary-password enforcement, origin checks, and role-checked API routes.
- Student-scoped reads. A student account can only fetch its linked student record, invoices, and payments.
- Issued invoices with line items, generated invoice numbers, term association, and a void operation requiring a reason.
- Payment recording with explicit invoice allocations, an idempotency key, one serializable database transaction, and retry on PostgreSQL serialization conflicts.
- Payment reversal instead of payment deletion. Reversal records the operator, time, reason, and audit event.
- Health reporting, request IDs, security headers, JSON request limits, and Docker health checks.
- A first-admin bootstrap path. It creates no known default account or password.

## Architecture

```text
Browser UI (index.html + app.js)
                 │ HTTPS + same-site session cookie
                 ▼
Express API (backend/src)
  ├── authentication and role checks
  ├── validation and billing rules
  ├── Prisma Client with PostgreSQL driver adapter
  └── transactional audit writes
                 │
                 ▼
PostgreSQL 17 (Docker volume, local port bound to 127.0.0.1)
```

Prisma 7 uses the `prisma-client` generator with an explicit generated-code path. The connection URL is in `prisma.config.ts`; runtime database connections use Prisma's PostgreSQL driver adapter. These follow the current [Prisma 7 generator guidance](https://www.prisma.io/docs/orm/v7/prisma-schema/overview/generators), [Prisma 7 configuration reference](https://www.prisma.io/docs/orm/v7/reference/prisma-cli-reference), and [Prisma Docker guide](https://www.prisma.io/docs/guides/deployment/docker).

## Database design

| Model | Purpose | Important rules |
|---|---|---|
| `User` | Staff and student sign-in identities | Unique normalized email; role; Argon2 password hash; first-login password-change flag |
| `Session` | Server-side sign-in session | Random cookie token is never stored raw; sessions expire and can be revoked |
| `Student` | University student record | Unique student number; optional one-to-one linked sign-in account |
| `AcademicTerm` | Semester or academic billing period | Unique term code; dates and planned/open/closed state |
| `Invoice` | A charge issued to one student for one term | Unique invoice number; currency; amount in minor units; issued/draft/void lifecycle |
| `InvoiceLine` | Itemized tuition or fee row | Quantity, per-unit amount, and calculated line total in minor units |
| `Payment` | A receipt for funds recorded by staff | Unique receipt and idempotency key; method, currency, recorder, posted/reversed state |
| `PaymentAllocation` | Portion of a payment applied to an invoice | Explicit many-to-many allocation; amount cannot silently disappear into an implicit FIFO rule |
| `AuditEvent` | Record of sensitive billing changes | Actor, action, target, request ID, details, and timestamp; written in the same transaction as its change |

Amounts are stored as integer minor units (`amountCents`) to avoid binary floating-point money arithmetic. The prototype's approved default is USD, so current invoices default to USD. Currency is still persisted on invoices and payments so a future currency change is explicit; the service rejects allocations whose currencies differ.

### Why invoices and allocations are separate

An invoice is a durable statement of a student's charge. A payment is a separate receipt because one payment may cover several invoices and one invoice may receive multiple partial payments. `PaymentAllocation` records that relationship and each allocated amount. The API rejects allocations that exceed an invoice's remaining posted balance. Payment status is accounted for when calculating balances, so reversing a payment releases its allocations without deleting the historical receipt.

Balances are computed from issued invoices and posted allocations. Invoice payment status is not stored as a second mutable source of truth. Invoices with recorded posted allocations cannot be voided until those payments have been reversed or reallocated.

## Access roles

| Role | Allowed work |
|---|---|
| `FINANCE_ADMIN` | Manage student accounts, create accounts, issue invoices, record and reverse payments, void invoices |
| `REGISTRAR` | Manage student records, academic terms, invoices, and payments; cannot reverse payments or void invoices |
| `STUDENT` | Read only their linked profile, invoices, and payment history |

Role checks run in the API. Hiding a browser button is not treated as authorization. There is no public registration endpoint. An administrator-provisioned account starts with a temporary password and must change it before accessing normal routes.

## API surface

All routes are under `/api` and return JSON. State-changing browser requests must include an allowed `Origin`. Sign-in sets an `HttpOnly`, `SameSite=Strict` cookie; production sets `Secure` when `NODE_ENV=production`.

For a browser UI, call the API with `credentials: "include"` and configure its exact origin in `FRONTEND_ORIGIN`. In production, serve the UI and API from the same site (normally through a reverse proxy). If they must be on different sites, the cookie and CSRF design needs a deliberate change before deployment.

| Method and route | Access | Purpose |
|---|---|---|
| `GET /api/health` | Public | API and database health |
| `POST /api/auth/login` | Public, rate limited | Start a session |
| `POST /api/auth/logout` | Signed in | Revoke current session |
| `GET /api/auth/me` | Signed in | Return current identity and role |
| `POST /api/auth/change-password` | Signed in | Replace temporary/current password and revoke sessions |
| `POST /api/accounts` | Finance admin | Create a registrar/student account with a temporary password |
| `GET /api/students` | Finance admin, registrar | List active student records |
| `GET /api/students/me` | Signed in | Current student's profile; staff may pass `studentId` |
| `POST /api/students` | Finance admin, registrar | Create a student record |
| `GET /api/terms` | Signed in | List academic terms |
| `POST /api/terms` | Finance admin, registrar | Create a planned term |
| `PATCH /api/terms/:id/status` | Finance admin, registrar | Open a planned term or close a term; closed terms cannot be reopened |
| `GET /api/invoices` | Signed in | List invoices; student data is scoped to its linked profile |
| `POST /api/invoices` | Finance admin, registrar | Issue an itemized invoice for an open term |
| `POST /api/invoices/:id/void` | Finance admin | Void an unpaid invoice with a reason |
| `GET /api/payments` | Signed in | List receipts; student data is scoped |
| `POST /api/payments` | Finance admin, registrar | Record and allocate a payment using `Idempotency-Key` |
| `POST /api/payments/:id/reverse` | Finance admin | Reverse a posted payment with a reason |

Amounts in write requests are integer minor units. For example, USD 125.00 is `12500` cents. Dates are ISO calendar dates or ISO timestamps as named by the field. The API returns a generic error for unexpected server failures and includes a request ID for support logs.

### Typical finance workflow

1. Bootstrap a finance administrator by setting both `ADMIN_EMAIL` and `ADMIN_PASSWORD` before first startup. The first password must be changed after sign-in.
2. Create a term with `POST /api/terms`, then open it with `PATCH /api/terms/:id/status` and `{ "status": "OPEN" }`.
3. Create a student with `POST /api/students`. When ready to give that student portal access, create a `STUDENT` account with `POST /api/accounts`, link the student record, and deliver the temporary password through an approved channel.
4. Issue a charge with `POST /api/invoices`. The server totals its line items, assigns an invoice number, checks that the term is open, and appends an audit record.
5. Record received funds with `POST /api/payments`. Supply an `Idempotency-Key` and allocations that add up exactly to the payment amount. Repeating the same key and payload returns the same receipt; using that key for different payment details returns `409 Conflict`.
6. If the receipt was entered incorrectly, a finance administrator calls `POST /api/payments/:id/reverse` with a reason. The original receipt remains in history and its allocations stop counting toward invoice balances.

Example invoice body:

```json
{
  "studentId": "student_record_id",
  "termId": "open_term_id",
  "dueAt": "2027-01-15",
  "lines": [
    { "description": "Tuition", "quantity": 1, "unitAmountCents": 125000 },
    { "description": "Registration", "quantity": 1, "unitAmountCents": 5000 }
  ]
}
```

Example payment body and header:

```http
POST /api/payments
Idempotency-Key: payment-entry-2026-00001
Content-Type: application/json
```

```json
{
  "studentId": "student_record_id",
  "amountCents": 50000,
  "currency": "USD",
  "method": "MOBILE_MONEY",
  "reference": "provider-reference",
  "allocations": [
    { "invoiceId": "invoice_record_id", "amountCents": 50000 }
  ]
}
```

## Run locally with Docker

Requirements: Docker Desktop with Compose and Node.js 24 or later for local CLI commands.

1. Copy `.env.example` to `.env` at the project root.
2. Replace `POSTGRES_PASSWORD` with a unique local password. To bootstrap the first admin, set both `ADMIN_EMAIL` and `ADMIN_PASSWORD`; the password must be at least 16 characters. These values are development credentials and must not be reused in production.
3. Run `docker compose up --build` from the project root. Compose waits for PostgreSQL health, applies pending Prisma migrations, then starts the API.
4. Check `http://localhost:3001/api/health` for `{ "status": "ok", "database": "connected" }`.
5. The API listens on `http://localhost:3001`; PostgreSQL is bound to the local machine only. The database lives in the named `uoh-postgres-data` volume. Use an alphanumeric local database password so the Compose-generated connection URL parses correctly.

To stop containers while retaining database data, use `docker compose down`. `docker compose down -v` also removes the local database volume and all data stored in it.

### Local demo accounts

Run `docker compose exec api npm run db:seed` after migrations. The seed command is repeatable and creates these local preview identities, two linked student records, an open demo term, two invoices, and one sample payment:

| Profile | Email | Password |
|---|---|---|
| Finance administrator | `finance.admin@uoh.demo` | `UohDemoAdmin2026!` |
| Registrar | `registrar@uoh.demo` | `UohDemoRegistrar2026!` |
| Student: Amira Hassan | `amira.student@uoh.demo` | `UohDemoAmira2026!` |
| Student: Yusuf Ali | `yusuf.student@uoh.demo` | `UohDemoYusuf2026!` |

These accounts are for local preview only. The seed passwords are intentionally public in the source and must never be reused outside this demo. The current static frontend is served separately with `python -m http.server 5173 --bind 127.0.0.1`; it still uses browser demo data and is not wired to these API accounts yet. Test backend sign-in directly at `POST http://localhost:3001/api/auth/login` with an `Origin: http://localhost:5173` header.

For local TypeScript development, copy `backend/.env.example` to `backend/.env`, set its `DATABASE_URL` password to match the root Compose `.env`, start the database with Compose, then run `npm ci`, `npm run db:generate`, `npm run db:migrate -- --name init`, and `npm run dev` from `backend/`. Set the admin bootstrap values in the local environment before first start if an initial account is needed.

## Important design choices

1. **PostgreSQL rather than browser storage.** It provides transactions, relational constraints, and shared records for multiple staff and student accounts.
2. **Prisma 7.10.1.** It gives the project a typed schema and migration workflow. The adapter-based client matches Prisma 7's current PostgreSQL setup.
3. **Opaque server-side sessions rather than browser-held JWTs.** A stolen session can be revoked in the database; the raw cookie token is not persisted there.
4. **Explicit payment allocations.** Finance staff select what a payment covers. The backend does not silently apply an institution-specific allocation policy.
5. **Idempotent payment recording.** Each request key is unique and bound to a hash of the normalized payment request. Repeating the same request returns its original receipt; reusing the key for different payment data returns a conflict.
6. **Immutable financial history by API policy.** Posted payments are reversed, invoices are voided, and audit events are appended. There are no endpoints to edit or delete posted money records.
7. **No payment gateway in this stage.** The API records a payment that finance staff say they received; it does not charge a card, call mobile-money providers, or verify bank settlement.
8. **One institution, one default currency for now.** A tenant boundary and multicurrency accounting policy have not been added. Currency defaults to USD to match the approved prototype.
9. **No student self-registration.** Finance administrators provision accounts so identities cannot be claimed by arbitrary users.

## Current limits and production follow-up

- The local demo account buttons are convenience shortcuts for this development preview. Remove them and replace seeded credentials before a real deployment.
- No production deployment, TLS termination, email delivery, student import, official receipt PDF, report export, payment provider, backup/restore procedure, or monitoring service is configured.
- The API uses in-memory rate limiting, suitable for a single local container but not a multi-replica production deployment.
- Compose has development-oriented local defaults and exposes PostgreSQL only on loopback. `RUN_MIGRATIONS=true` applies migrations at API startup for local use; production should set it to `false` and apply `npm run db:deploy` once as a deployment job before new app replicas start. Production also needs managed secret injection, HTTPS, a private database network, backup and restore drills, and restricted operator access.
- Audit rows are append-only through the application API, but a database owner can still alter them. A production compliance policy may require database privileges/triggers, immutable external storage, and a defined retention period.
- `REGISTRAR` can issue invoices and record payments by design in this first pass; the university must review that separation of duties before production.
- The dependency lockfile pins the Prisma packages and overrides the affected `effect` transitive dependency to 3.22.1; the dependency resolution reported zero known advisories at implementation time.
- The package manifest explicitly allows install scripts only for the version-locked Prisma engine/CLI, Argon2 native binding, and esbuild binary packages required by this build. This avoids relying on broad install-script permission under newer npm releases.
- Initial admin bootstrap is environment-driven and intentionally does not reset an existing password. Remove bootstrap credentials after the first account is created.

The UI now uses `/api/auth/me` and the existing account, student, term, invoice, and payment routes. Before real financial use, the university should confirm currency, term rules, refund/reversal authority, invoice numbering, access policy, data-retention rules, and payment allocation procedures. The app still records staff-reported payments only; a payment provider integration and finance-approved settlement workflow remain future work.
