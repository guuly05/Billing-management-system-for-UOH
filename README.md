# University of Hargeisa Billing Management System Demo

This repository contains a demonstration billing management system for the University of Hargeisa. It shows how student billing staff can manage academic terms, issue itemized invoices, record payments, and review balances, while students can sign in to view their own invoices and payment history.

This is a software demo, not an official university service and not a production accounting or payment platform. Payments entered here are records of funds received elsewhere; the app does not charge cards or contact a bank or mobile money provider.

## What is included

- **Student portal:** sign in, review invoices, see paid and outstanding amounts, and view payment history.
- **Finance and registrar workspace:** view the student directory and billing ledger, add students, issue invoices, record payments, and manage academic terms.
- **Finance administrator access:** provision student portal accounts and manage finance-only actions.
- **Shared database:** PostgreSQL stores user accounts, sessions, students, terms, invoices, payment allocations, payments, and audit events.
- **Server API:** Node.js, TypeScript, Express, Prisma ORM, and PostgreSQL, launched with Docker Compose.
- **Web interface:** `index.html` and `app.js`, served locally and connected to the API with authenticated HTTP-only session cookies.

The API enforces user roles and limits student accounts to their own linked records. Invoice and payment changes are written to the database, so staff and students see shared records after signing in.

## Run locally

Requirements: Docker Desktop with Docker Compose, and Python 3 (for the static web server).

1. Copy `.env.example` to `.env` in the project root.
2. In `.env`, replace `POSTGRES_PASSWORD` with a unique local password. If port `5432` is occupied, set `POSTGRES_PORT=55432`.
3. Start the database and API:

   ```powershell
   docker compose up --build -d
   ```

4. Create the local preview accounts and sample billing data:

   ```powershell
   docker compose exec api npm run db:seed
   ```

5. From the project root, serve the frontend:

   ```powershell
   python -m http.server 5173 --bind 127.0.0.1
   ```

6. Open [http://localhost:5173](http://localhost:5173). The API health endpoint is [http://localhost:3001/api/health](http://localhost:3001/api/health).

To stop the services while keeping database data, run `docker compose down`. The database is stored in the `uoh-postgres-data` Docker volume. `docker compose down -v` deletes that volume and its data.

## Local preview accounts

The repeatable seed command creates the following local-only demo accounts:

| Role | Email | Password |
|---|---|---|
| Finance administrator | `finance.admin@uoh.demo` | `UohDemoAdmin2026!` |
| Registrar | `registrar@uoh.demo` | `UohDemoRegistrar2026!` |
| Student: Amira Hassan | `amira.student@uoh.demo` | `UohDemoAmira2026!` |
| Student: Yusuf Ali | `yusuf.student@uoh.demo` | `UohDemoYusuf2026!` |

These public demo credentials are deliberately for local previews only. Never reuse them for real accounts or a deployed service. The seed also creates two linked student profiles, an open demo academic term, invoices, and a sample payment.

## Project layout

```text
index.html                         Web page and visual design
app.js                             API-connected frontend behavior
backend/src/                       Express API, auth, and billing routes
backend/prisma/schema.prisma       PostgreSQL data model
backend/prisma/migrations/         Versioned database migration
backend/prisma/seed.ts             Repeatable local preview data
docker-compose.yml                 PostgreSQL and API services
docs/APP.md                        App screens, behavior, and current scope
docs/BACKEND_DATABASE.md           Backend, API, data model, and setup details
scripts/publish-file-by-file.ps1   Optional file-by-file Git commit/push helper
```

## Publishing changes

The optional PowerShell helper creates one commit per changed file, then pushes the branch to `origin`. Run it from the project root after confirming the GitHub account has push access:

```powershell
./scripts/publish-file-by-file.ps1
```

The root `.gitignore` excludes local environment files, dependencies, generated build output, Hallmark working metadata, and unrelated assignment documents in this workspace.

## More documentation

- [Application overview](docs/APP.md)
- [Backend and database guide](docs/BACKEND_DATABASE.md)

