# University of Hargeisa Student Billing

- Version: v1.3 · API-connected preview · Updated: 2026-12-10
- Frontend: `index.html` + `app.js`
- Backend guide: [`BACKEND_DATABASE.md`](BACKEND_DATABASE.md)

## Current behavior

The interface uses the Express API and PostgreSQL database. It no longer loads demo students or billing records from browser storage. Browser local storage is used only for the user's light or dark theme preference.

Students sign in to see their own account balance, issued invoices, and payment history. Finance administrators and registrars share the student directory and billing ledger. Staff can add students, issue invoices for open academic terms, and record payments against an invoice. Finance administrators can provision student portal accounts. The backend enforces roles and student-specific data access.

## Routes

| Screen | Hash route | Access |
|---|---|---|
| Sign-in | `/` | Public |
| Billing overview | `#/dashboard` | All signed-in roles |
| Student payment history | `#/student/history` | Student |
| Student register | `#/admin/students` | Finance administrator, registrar |
| Billing ledger | `#/admin/ledger` | Finance administrator, registrar |
| Academic terms and setup | `#/settings` | Finance administrator, registrar |

## Data and figures

The server is the authority for users, student records, academic terms, invoices, payments, allocations, and audit events. Money is represented as integer cents in PostgreSQL. Student balance is the sum of issued invoice totals less their posted payment allocations; overdue amount is based on each remaining invoice balance and due date.

| Figure | Formula |
|---|---|
| Total charges | Sum of issued invoice totals |
| Paid | Sum of posted allocations |
| Balance due | Issued invoice totals less posted allocations |
| Overdue | Remaining amount on invoices due before today |

## Local preview

Start PostgreSQL and the API with `docker compose up -d`, then serve the frontend from the project root with `python -m http.server 5173 --bind 127.0.0.1`. Open `http://localhost:5173`. The local demo accounts are listed in [`BACKEND_DATABASE.md`](BACKEND_DATABASE.md). Seed the database with `docker compose exec api npm run db:seed`.

The browser sends authenticated requests with `credentials: "include"` to `http://localhost:3001/api`. API sessions are HttpOnly cookies. Create students, invoices, payments, and terms from the UI; reload the page or sign in as another account to see the shared database records.

## Deliberate limits

This preview records payments reported by staff; it does not connect to a bank, card network, or mobile-money provider. Currency defaults to USD. Confirm university currency and finance policies before real financial use. Before production, configure HTTPS and managed secrets, backups, deployment monitoring, and approved payment settlement processes.

## Change history

| Version | Changes |
|---|---|
| v1.0 | Single-file billing prototype with local demo data |
| v1.1 | University of Hargeisa name and Hallmark visual redesign |
| v1.2 | Express API, Prisma schema and migration, PostgreSQL Docker Compose, access controls |
| v1.3 | Replaced demo data and role switcher with real sign-in and API-backed billing screens |
