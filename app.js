"use strict";

const API = "http://localhost:3001/api";
const CONFIG = { name: "University of Hargeisa", currency: "USD", locale: "en-US" };
const app = document.querySelector("#app");
const modal = document.querySelector("#modal");
const session = { user: null };
const db = { student: null, students: [], invoices: [], payments: [], terms: [] };
let route = location.hash.slice(1) || "/dashboard", query = "", toastTimer, viewedStudentId = null;
const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const money = cents => new Intl.NumberFormat(CONFIG.locale, { style: "currency", currency: CONFIG.currency }).format((cents || 0) / 100);
const day = value => value ? String(value).slice(0, 10) : "";
const date = value => value ? new Intl.DateTimeFormat(CONFIG.locale, { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(new Date(`${day(value)}T00:00:00Z`)) : "—";
const today = () => new Date().toISOString().slice(0, 10);
const initials = name => String(name || "?").split(/\s+/).slice(0, 2).map(x => x[0] || "").join("").toUpperCase();
const fullName = student => [student?.firstName, student?.lastName].filter(Boolean).join(" ");
const css = role => role === "FINANCE_ADMIN" ? "Finance admin" : role === "REGISTRAR" ? "Registrar" : "Student";
const isStaff = () => ["FINANCE_ADMIN", "REGISTRAR"].includes(session.user?.role);
const canAdmin = () => session.user?.role === "FINANCE_ADMIN";

async function request(path, options = {}) {
  const response = await fetch(`${API}${path}`, {
    credentials: "include",
    ...options,
    headers: { ...(options.body ? { "Content-Type": "application/json" } : {}), ...(options.headers || {}) },
    body: options.body ? JSON.stringify(options.body) : undefined
  });
  if (response.status === 204) return null;
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && !path.endsWith("/login")) { session.user = null; render(); }
    throw new Error(body.error || `Request failed (${response.status})`);
  }
  return body;
}

async function loadData() {
  const studentRole = session.user.role === "STUDENT";
  const tasks = [
    request(studentRole ? "/students/me" : "/students"),
    request(studentRole ? `/invoices?studentId=${encodeURIComponent(session.user.studentId || "")}` : "/invoices"),
    request(studentRole ? `/payments?studentId=${encodeURIComponent(session.user.studentId || "")}` : "/payments"),
    request("/terms")
  ];
  const [studentResult, invoiceResult, paymentResult, termResult] = await Promise.all(tasks);
  db.student = studentRole ? studentResult.student : null;
  db.students = studentRole ? (db.student ? [db.student] : []) : studentResult.students;
  db.invoices = invoiceResult.invoices || [];
  db.payments = paymentResult.payments || [];
  db.terms = termResult.terms || [];
}

function studentFor(id) { return db.students.find(s => s.id === id) || null; }
function entries(studentId) {
  const charges = db.invoices.filter(i => (!studentId || i.studentId === studentId) && i.status !== "VOID").map(i => ({
    id: i.id, studentId: i.studentId, type: "charge", description: i.lines?.map(line => line.description).join(", ") || `Invoice ${i.invoiceNumber}`,
    amountCents: i.totalCents, paidCents: i.paidCents || 0, date: day(i.dueAt), reference: i.invoiceNumber, invoiceStatus: i.status, term: i.term?.name
  }));
  const payments = db.payments.filter(p => !studentId || p.studentId === studentId).map(p => ({
    id: p.id, studentId: p.studentId, type: "payment", description: `Payment ${p.receiptNumber}`, amountCents: p.amountCents,
    date: day(p.receivedAt), method: p.method.replaceAll("_", " ").toLowerCase(), reference: p.reference || p.receiptNumber, paymentStatus: p.status
  }));
  return [...charges, ...payments].sort((a, b) => b.date.localeCompare(a.date));
}
function balance(studentId) {
  const invoices = db.invoices.filter(i => i.studentId === studentId && i.status === "ISSUED");
  const total = invoices.reduce((sum, i) => sum + i.totalCents, 0);
  const paid = invoices.reduce((sum, i) => sum + Math.min(i.totalCents, i.paidCents || 0), 0);
  const overdue = invoices.filter(i => day(i.dueAt) < today()).reduce((sum, i) => sum + Math.max(0, i.totalCents - (i.paidCents || 0)), 0);
  return { total, paid, balance: Math.max(0, total - paid), overdue };
}
function status(entry) {
  if (entry.type === "payment") return entry.paymentStatus === "REVERSED" ? "reversed" : "paid";
  if (entry.invoiceStatus === "VOID") return "void";
  if (entry.paidCents >= entry.amountCents) return "paid";
  if (entry.paidCents > 0) return "partial";
  return entry.date < today() ? "overdue" : "due";
}
function badge(value) {
  const label = ({ paid: "Paid", due: "Due", overdue: "Overdue", partial: "Partially paid", reversed: "Reversed", void: "Void" })[value] || value;
  return `<span class="badge ${value}">${esc(label)}</span>`;
}
function stat(label, value, note, icon) { return `<article class="card stat"><div class="statlabel">${label}<span style="float:right">${icon}</span></div><div class="statvalue">${value}</div><div class="statnote">${note}</div></article>`; }
function title(heading, description, action = "") { return `<div class="pagehead"><div><h1>${heading}</h1><p>${description}</p></div>${action}</div>`; }
function navItems() {
  return isStaff() ? [["/dashboard", "⌂", "Overview"], ["/admin/students", "♙", "Students"], ["/admin/ledger", "▤", "Billing ledger"], ["/settings", "⚙", "Settings"]] : [["/dashboard", "⌂", "My account"], ["/student/history", "◷", "Payment history"]];
}
function sidebar() {
  const name = isStaff() ? session.user.email : fullName(db.student) || session.user.email;
  return `<aside class="sidebar" id="sidebar"><div class="brand"><span class="brandmark" aria-hidden="true">UoH</span><span>${esc(CONFIG.name)}</span></div><div class="navlabel">Workspace</div><nav class="nav">${navItems().map(([path, icon, label]) => `<a href="#${path}" class="${route.split("?")[0] === path ? "active" : ""}"><span class="navicon">${icon}</span>${label}</a>`).join("")}</nav><div class="sidebottom"><div class="prototype">Live · connected to billing API</div><div class="profile"><span class="avatar">${initials(name)}</span><span><b>${esc(name)}</b><br><small>${css(session.user.role)}</small></span></div></div></aside>`;
}
function topbar() {
  const label = navItems().find(item => item[0] === route.split("?")[0])?.[2] || "Overview";
  return `<header class="topbar"><div class="actions"><button class="iconbtn menu-btn" data-action="menu" aria-label="Open navigation">☰</button><span class="muted">${esc(CONFIG.name)} <span aria-hidden="true">/</span> ${esc(label)}</span></div><div class="topright"><span class="muted">${esc(session.user.email)}</span><button class="btn small" data-action="logout">Sign out</button><button class="iconbtn" data-action="theme" aria-label="Toggle theme" title="Toggle theme">◐</button></div></header>`;
}
function shell(content) { app.innerHTML = `<div class="shell">${sidebar()}<div class="main">${topbar()}<main class="content">${content}</main></div></div>`; }
function loginView(message = "") {
  app.innerHTML = `<main class="auth-page"><section class="auth-card"><div class="brand auth-brand"><span class="brandmark">UoH</span><span>${esc(CONFIG.name)}</span></div><p class="eyebrow">STUDENT BILLING PORTAL</p><h1>Sign in to your account</h1><p class="muted">Your account, invoices, and payment history in one place.</p>${message ? `<p class="notice" role="alert">${esc(message)}</p>` : ""}<form id="login-form"><div class="field"><label for="login-email">University email</label><input class="input" name="email" id="login-email" type="email" autocomplete="username" required></div><div class="field"><label for="login-password">Password</label><input class="input" name="password" id="login-password" type="password" autocomplete="current-password" required></div><button class="btn primary" style="width:100%;margin-top:8px" type="submit">Sign in</button></form><details class="demo-access"><summary>Local demo accounts</summary><div class="demo-buttons">${[["Finance admin", "finance.admin@uoh.demo", "UohDemoAdmin2026!"], ["Registrar", "registrar@uoh.demo", "UohDemoRegistrar2026!"], ["Amira Hassan · student", "amira.student@uoh.demo", "UohDemoAmira2026!"], ["Yusuf Ali · student", "yusuf.student@uoh.demo", "UohDemoYusuf2026!"]].map(([label, email, password]) => `<button type="button" class="btn small" data-action="fill-login" data-email="${email}" data-password="${password}">${label}</button>`).join("")}</div></details><small class="muted">Demo accounts are for local preview only.</small></section></main>`;
}
function passwordChangeView() {
  app.innerHTML = `<main class="auth-page"><section class="auth-card"><div class="brand auth-brand"><span class="brandmark">UoH</span><span>${esc(CONFIG.name)}</span></div><h1>Choose a new password</h1><p class="muted">Your administrator gave you a temporary password. Set a new password with at least 14 characters to continue.</p><form id="password-form"><div class="field"><label for="current-password">Temporary password</label><input class="input" id="current-password" name="currentPassword" type="password" autocomplete="current-password" required></div><div class="field"><label for="new-password">New password</label><input class="input" id="new-password" name="newPassword" type="password" minlength="14" autocomplete="new-password" required></div><button class="btn primary" type="submit">Update password</button></form><button class="btn" data-action="logout">Sign out</button></section></main>`;
}
function studentDashboard(studentId = session.user.studentId) {
  const s = studentFor(studentId) || (studentId === session.user.studentId ? db.student : null), b = balance(s?.id), recent = entries(s?.id);
  const displayName = fullName(s) || session.user.email, next = db.invoices.filter(i => i.status === "ISSUED" && i.studentId === s?.id && (i.paidCents || 0) < i.totalCents).sort((a, b) => day(a.dueAt).localeCompare(day(b.dueAt)))[0];
  const accountId = s?.studentNumber || "Student portal";
  return `${title(`Good day, ${esc(displayName.split(" ")[0])}`, `${esc(s?.programme || "Student")} · Student ID ${esc(accountId)}`, isStaff() ? `<button class="btn" data-action="back-students">← Back to students</button>` : "")}<section class="card studenthero"><div><small class="muted">Current balance due</small><div class="balancebig">${money(b.balance)}</div><div class="hero-meta"><span>Total charges<strong>${money(b.total)}</strong></span><span>Paid so far<strong>${money(b.paid)}</strong></span>${b.overdue ? `<span style="color:var(--danger)">Overdue<strong>${money(b.overdue)}</strong></span>` : ""}</div></div>${badge(b.balance ? b.overdue ? "overdue" : "due" : "paid")}</section><div class="stats">${stat("Total billed", money(b.total), "Issued invoices", "▤")}${stat("Payments made", money(b.paid), "Posted payments", "✓")}${stat("Balance due", money(b.balance), b.overdue ? `${money(b.overdue)} overdue` : "Remaining balance", "◷")}${stat("Next due date", next ? date(next.dueAt) : "None", next?.term?.name || "Upcoming invoice", "⌁")}</div><section class="card panel"><div class="panelhead"><div><h2>Recent activity</h2><small>Invoices and payments on this account</small></div>${isStaff() ? "" : `<a class="btn small" href="#/student/history">View history</a>`}</div>${entryTable(recent.slice(0, 8))}</section>`;
}
function adminDashboard() {
  const allEntries = entries(), students = db.students, invoices = db.invoices.filter(i => i.status === "ISSUED"), charges = invoices.reduce((sum, i) => sum + i.totalCents, 0), payments = db.payments.filter(p => p.status === "POSTED").reduce((sum, p) => sum + p.amountCents, 0), outstanding = students.reduce((sum, s) => sum + balance(s.id).balance, 0), overdue = students.reduce((sum, s) => sum + balance(s.id).overdue, 0);
  const max = Math.max(1, ...students.map(s => balance(s.id).total));
  return `${title("Billing overview", "Live balances, invoices, and collections.", `<button class="btn primary" data-action="new-entry">＋ Create invoice or record payment</button>`)}<div class="stats">${stat("Students", students.length, "Active student records", "♙")}${stat("Total billed", money(charges), "Issued invoices", "▤")}${stat("Payments received", money(payments), "Posted payments", "↙")}${stat("Outstanding", money(outstanding), `${money(overdue)} overdue`, "◷")}</div><div class="grid2"><section class="card panel"><div class="panelhead"><div><h2>Outstanding by student</h2><small>Balances from issued invoices and allocated payments</small></div><a class="btn small" href="#/admin/students">All students</a></div><div class="barlist">${students.map(s => `<div class="barrow"><span>${esc(fullName(s).split(" ")[0])}</span><div class="bartrack"><div class="barfill" style="width:${Math.max(0, Math.min(100, balance(s.id).total / max * 100))}%"></div></div><b style="text-align:right">${money(balance(s.id).balance)}</b></div>`).join("") || `<div class="empty">No students yet.</div>`}</div></section><section class="card panel"><div class="panelhead"><div><h2>Needs attention</h2><small>Overdue balances</small></div></div><div class="activity">${students.filter(s => balance(s.id).overdue).map(s => `<div class="activityrow"><span class="dot"></span><div><b>${esc(fullName(s))}</b><div class="muted">${esc(s.studentNumber)} · ${money(balance(s.id).overdue)} overdue</div></div></div>`).join("") || `<div class="empty" style="padding:20px">No overdue balances.</div>`}</div></section></div><section class="card panel"><div class="panelhead"><div><h2>Recent billing activity</h2><small>Latest entries from the database</small></div><a class="btn small" href="#/admin/ledger">Open ledger</a></div>${entryTable(allEntries.slice(0, 10), true)}</section>`;
}
function entryTable(rows, staff = false) {
  if (!rows.length) return `<div class="empty">No billing records yet.</div>`;
  return `<div class="tablewrap"><table><thead><tr>${staff ? "<th>Student</th>" : ""}<th>Description</th><th>${staff ? "Due / received" : "Due / paid"}</th><th>Type / status</th><th style="text-align:right">Amount</th></tr></thead><tbody>${rows.map(entry => {
    const student = studentFor(entry.studentId), state = status(entry);
    return `<tr>${staff ? `<td><div class="person"><span class="avatar">${initials(fullName(student))}</span><span><b>${esc(fullName(student) || "Student")}</b><br><small>${esc(student?.studentNumber)}</small></span></div></td>` : ""}<td><b>${esc(entry.description)}</b><br><small>${esc(entry.type === "payment" ? `${entry.method}${entry.reference ? ` · ${entry.reference}` : ""}` : `${entry.reference}${entry.term ? ` · ${entry.term}` : "Invoice"}`)}</small></td><td>${date(entry.date)}</td><td>${entry.type === "payment" ? badge(entry.paymentStatus === "REVERSED" ? "reversed" : "paid") : badge(state)}</td><td style="text-align:right;color:${entry.type === "payment" ? "var(--success)" : "inherit"}">${entry.type === "payment" ? "−" : ""}${money(entry.amountCents)}</td></tr>`;
  }).join("")}</tbody></table></div>`;
}
function historyView() { return `${title("Payment history", "Your invoices and recorded payments.")}<section class="card panel"><div class="panelhead"><div><h2>${esc(fullName(db.student))} · ${esc(db.student?.studentNumber)}</h2><small>Records loaded from the billing database</small></div></div>${entryTable(entries(session.user.studentId))}</section>`; }
function studentRows(rows) {
  if (!rows.length) return `<div class="empty">No students found.</div>`;
  return `<div class="tablewrap"><table><thead><tr><th>Student</th><th>Student ID</th><th>Programme</th><th>Balance due</th><th>Portal</th><th></th></tr></thead><tbody>${rows.map(s => { const b = balance(s.id); return `<tr><td><div class="person"><span class="avatar">${initials(fullName(s))}</span><b>${esc(fullName(s))}</b></div></td><td>${esc(s.studentNumber)}</td><td>${esc(s.programme || s.cohort || "—")}</td><td><b>${money(b.balance)}</b><br>${badge(b.balance ? b.overdue ? "overdue" : "due" : "paid")}</td><td>${s.userId ? `<span class="badge paid">Login active</span>` : `<span class="badge due">No login</span>`}</td><td class="actions"><button class="btn small" data-action="view-student" data-id="${esc(s.id)}">View account</button>${canAdmin() && !s.userId ? `<button class="btn small" data-action="new-account" data-id="${esc(s.id)}">Create login</button>` : ""}</td></tr>`; }).join("")}</tbody></table></div>`;
}
function studentsView() {
  const rows = db.students.filter(s => `${fullName(s)} ${s.studentNumber} ${s.programme || ""} ${s.cohort || ""}`.toLowerCase().includes(query.toLowerCase()));
  return `${title("Students", "Manage student records and view balances.", `<button class="btn primary" data-action="new-student">＋ Add student</button>`)}<section class="card panel"><div class="filterbar"><input class="input" id="search-students" placeholder="Search name, ID, or programme…" value="${esc(query)}" aria-label="Search students"><span class="muted" style="align-self:center">${rows.length} students</span></div><div id="student-table">${studentRows(rows)}</div></section>`;
}
function ledgerView() {
  let rows = entries();
  if (query) rows = rows.filter(e => `${fullName(studentFor(e.studentId))} ${studentFor(e.studentId)?.studentNumber} ${e.description} ${e.reference}`.toLowerCase().includes(query.toLowerCase()));
  return `${title("Billing ledger", "Database-backed invoices and payment receipts.", `<button class="btn primary" data-action="new-entry">＋ Create invoice or record payment</button>`)}<section class="card panel"><div class="filterbar"><input class="input" id="search-ledger" placeholder="Search student, receipt, invoice…" value="${esc(query)}" aria-label="Search billing ledger"></div>${entryTable(rows, true)}</section>`;
}
function settingsView() {
  const terms = db.terms.map(t => `<tr><td>${esc(t.name)}</td><td>${esc(t.code)}</td><td>${date(t.startsOn)} – ${date(t.endsOn)}</td><td>${badge(t.status === "OPEN" ? "paid" : t.status === "CLOSED" ? "void" : "due")}</td></tr>`).join("");
  return `${title("Settings", "Connected workspace information and academic terms.", `<button class="btn primary" data-action="new-term">＋ Add term</button>`)}<section class="card panel"><h2>Live backend</h2><p class="muted">This screen is connected to PostgreSQL through the University billing API. Sign-in and account access are checked by the server.</p><p>Signed in as <b>${esc(session.user.email)}</b> · Role <b>${css(session.user.role)}</b></p><p>Currency <b>${CONFIG.currency}</b> · Students <b>${db.students.length}</b> · Invoices <b>${db.invoices.length}</b> · Payments <b>${db.payments.length}</b></p></section><section class="card panel"><div class="panelhead"><div><h2>Academic terms</h2><small>Invoices can be issued only in an open term.</small></div></div>${terms ? `<div class="tablewrap"><table><thead><tr><th>Term</th><th>Code</th><th>Dates</th><th>Status</th></tr></thead><tbody>${terms}</tbody></table></div>` : `<div class="empty">No terms created yet.</div>`}</section>`;
}
function render() {
  if (!session.user) { loginView(); return; }
  if (session.user.mustChangePassword) { passwordChangeView(); return; }
  if (!db.student && session.user.role === "STUDENT") { app.innerHTML = `<main class="auth-page"><section class="auth-card"><h1>No student record is linked</h1><p>Please contact the registrar.</p><button class="btn" data-action="logout">Sign out</button></section></main>`; return; }
  if (!isStaff() && route.startsWith("/admin")) route = "/dashboard";
  const views = { "/dashboard": () => isStaff() ? adminDashboard() : studentDashboard(), "/student/preview": () => studentDashboard(viewedStudentId), "/student/history": historyView, "/admin/students": studentsView, "/admin/ledger": ledgerView, "/settings": settingsView };
  shell((views[route.split("?")[0]] || (() => isStaff() ? adminDashboard() : studentDashboard()))());
}
function openModal(heading, body, submit, action) {
  modal.innerHTML = `<form id="modal-form"><div class="modalhead"><h2 id="modal-title">${heading}</h2></div><div class="modalbody">${body}</div><div class="modalfoot"><button type="button" class="btn" data-action="close-modal">Cancel</button><button class="btn primary" type="submit" data-action="${action}">${submit}</button></div></form>`;
  modal.showModal(); modal.querySelector("input,select")?.focus();
}
function entryForm() {
  const active = db.terms.filter(t => t.status === "OPEN");
  const studentOptions = db.students.map(s => `<option value="${esc(s.id)}">${esc(fullName(s))} · ${esc(s.studentNumber)}</option>`).join("");
  if (!studentOptions) { showToast("Add a student before billing."); return; }
  openModal("Create invoice or record payment", `<div class="formgrid"><div class="field full"><label for="entry-student">Student</label><select class="select" id="entry-student" name="studentId" required>${studentOptions}</select></div><div class="field"><label for="entry-type">Action</label><select class="select" name="type" id="entry-type"><option value="charge">Issue invoice</option><option value="payment">Record payment</option></select></div><div class="field"><label for="entry-amount">Amount (${CONFIG.currency})</label><input class="input" name="amount" id="entry-amount" type="number" min="0.01" step="0.01" required placeholder="0.00"></div><div class="field full"><label for="entry-description">Description</label><input class="input" name="description" id="entry-description" required placeholder="e.g. Tuition and registration"></div><div class="field"><label for="entry-date" id="entry-date-label">Invoice due date</label><input class="input" name="date" id="entry-date" type="date" value="${today()}" required></div><div class="field" id="term-field"><label for="entry-term">Open academic term</label><select class="select" id="entry-term" name="termId" ${active.length ? "required" : "disabled"}>${active.map(t => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join("")}</select>${active.length ? "" : `<small class="error">Create and open an academic term in Settings first.</small>`}</div><div class="field" id="invoice-field" hidden><label for="entry-invoice">Apply to invoice</label><select class="select" id="entry-invoice" name="invoiceId"></select></div><div class="field" id="method-field" hidden><label for="entry-method">Payment method</label><select class="select" name="method" id="entry-method"><option value="CASH">Cash</option><option value="BANK_TRANSFER">Bank transfer</option><option value="MOBILE_MONEY">Mobile money</option><option value="CARD">Card</option><option value="OTHER">Other</option></select></div><div class="field full"><label for="entry-reference">Reference (optional)</label><input class="input" name="reference" id="entry-reference" placeholder="Bank or mobile money reference"></div></div><p class="muted" style="margin:13px 0 0;font-size:12px">Invoices and receipts are saved in the central database.</p>`, "Save record", "save-entry");
  updateEntryForm();
}
function updateEntryForm() {
  const form = modal.querySelector("#modal-form"); if (!form) return;
  const payment = form.elements.type.value === "payment", studentId = form.elements.studentId.value;
  form.querySelector("#term-field").hidden = payment; form.querySelector("#invoice-field").hidden = !payment; form.querySelector("#method-field").hidden = !payment;
  form.querySelector("#entry-date-label").textContent = payment ? "Date received" : "Invoice due date";
  form.elements.description.placeholder = payment ? "e.g. Tuition payment" : "e.g. Tuition and registration";
  form.elements.description.required = !payment;
  const due = db.invoices.filter(i => i.studentId === studentId && i.status === "ISSUED" && (i.paidCents || 0) < i.totalCents);
  form.elements.invoiceId.innerHTML = due.map(i => `<option value="${esc(i.id)}">${esc(i.invoiceNumber)} · ${money(i.totalCents - (i.paidCents || 0))} due</option>`).join("");
  form.elements.invoiceId.required = payment;
  const selectedInvoice = due.find(i => i.id === form.elements.invoiceId.value);
  if (payment && selectedInvoice) form.elements.amount.max = ((selectedInvoice.totalCents - (selectedInvoice.paidCents || 0)) / 100).toFixed(2);
  else form.elements.amount.removeAttribute("max");
  if (payment && !due.length) showToast("This student has no open invoice for a payment allocation.");
}
function studentForm() {
  openModal("Add student", `<div class="formgrid"><div class="field full"><label for="student-name">Full name</label><input class="input" name="name" id="student-name" required></div><div class="field"><label for="student-number">Student ID</label><input class="input" name="studentNumber" id="student-number" required></div><div class="field"><label for="student-programme">Programme</label><input class="input" name="programme" id="student-programme" placeholder="e.g. Computer Science"></div><div class="field"><label for="student-cohort">Cohort</label><input class="input" name="cohort" id="student-cohort" placeholder="e.g. 2026"></div><div class="field"><label for="student-email">Email (optional)</label><input class="input" name="email" id="student-email" type="email"></div></div>`, "Add student", "save-student");
}
function accountForm(studentId) {
  const student = studentFor(studentId); if (!student) return;
  openModal("Create student portal login", `<p>Create a login for <b>${esc(fullName(student))}</b>. Give the temporary password to the student securely.</p><div class="field"><label for="account-email">Email</label><input class="input" id="account-email" name="email" type="email" value="${esc(student.email || "")}" required></div><div class="field"><label for="account-password">Temporary password (16+ characters)</label><input class="input" id="account-password" name="temporaryPassword" minlength="16" required></div>`, "Create account", "save-account");
}
function termForm() {
  openModal("Add academic term", `<div class="formgrid"><div class="field"><label for="term-code">Term code</label><input class="input" name="code" id="term-code" required placeholder="2027-SPRING"></div><div class="field"><label for="term-name">Term name</label><input class="input" name="name" id="term-name" required placeholder="Spring Semester 2027"></div><div class="field"><label for="term-start">Starts on</label><input class="input" type="date" name="startsOn" id="term-start" required></div><div class="field"><label for="term-end">Ends on</label><input class="input" type="date" name="endsOn" id="term-end" required></div><div class="field full"><label><input type="checkbox" name="open" checked> Open this term for invoicing</label></div></div>`, "Create term", "save-term");
}
function showToast(message) { document.querySelector(".toast")?.remove(); const el = document.createElement("div"); el.className = "toast"; el.setAttribute("role", "status"); el.textContent = message; document.body.append(el); clearTimeout(toastTimer); toastTimer = setTimeout(() => el.remove(), 3800); }
async function refresh() { await loadData(); render(); }
async function submitAction(action) {
  const form = modal.querySelector("#modal-form"), fd = new FormData(form);
  if (action === "save-student") {
    const parts = String(fd.get("name") || "").trim().split(/\s+/), firstName = parts.shift() || "", lastName = parts.join(" ") || firstName;
    await request("/students", { method: "POST", body: { studentNumber: fd.get("studentNumber"), firstName, lastName, ...(fd.get("email") ? { email: fd.get("email") } : {}), ...(fd.get("programme") ? { programme: fd.get("programme") } : {}), ...(fd.get("cohort") ? { cohort: fd.get("cohort") } : {}) } });
    modal.close(); await refresh(); showToast("Student saved to the database."); return;
  }
  if (action === "save-account") {
    await request("/accounts", { method: "POST", body: { email: fd.get("email"), role: "STUDENT", studentId: modal.dataset.studentId, temporaryPassword: fd.get("temporaryPassword") } });
    modal.close(); await refresh(); showToast("Student portal account created."); return;
  }
  if (action === "save-term") {
    const term = (await request("/terms", { method: "POST", body: { code: fd.get("code"), name: fd.get("name"), startsOn: fd.get("startsOn"), endsOn: fd.get("endsOn") } })).term;
    if (fd.get("open")) await request(`/terms/${term.id}/status`, { method: "PATCH", body: { status: "OPEN" } });
    modal.close(); await refresh(); showToast("Academic term saved."); return;
  }
  if (action === "save-entry") {
    const amountCents = Math.round(Number(fd.get("amount")) * 100), studentId = fd.get("studentId"), payment = fd.get("type") === "payment", selectedDate = fd.get("date");
    if (payment) {
      const invoice = db.invoices.find(i => i.id === fd.get("invoiceId"));
      if (!invoice) throw new Error("Choose an invoice with a balance due.");
      const result = await request("/payments", { method: "POST", headers: { "Idempotency-Key": crypto.randomUUID() }, body: { studentId, amountCents, currency: "USD", method: fd.get("method"), reference: fd.get("reference") || undefined, receivedAt: `${selectedDate}T12:00:00.000Z`, allocations: [{ invoiceId: invoice.id, amountCents }] } });
      modal.close(); await refresh(); showToast(`Payment recorded · ${result.payment.receiptNumber}`); return;
    }
    const termId = fd.get("termId"); if (!termId) throw new Error("Create and open an academic term before issuing invoices.");
    await request("/invoices", { method: "POST", body: { studentId, termId, dueAt: selectedDate, lines: [{ description: fd.get("description"), quantity: 1, unitAmountCents: amountCents }] } });
    modal.close(); await refresh(); showToast("Invoice issued and saved.");
  }
}
async function act(action, element) {
  try {
    if (action === "menu") { document.querySelector("#sidebar")?.classList.toggle("open"); return; }
    if (action === "theme") { const root = document.documentElement; root.dataset.theme = root.dataset.theme === "dark" ? "light" : "dark"; localStorage.setItem("student-billing:theme", root.dataset.theme); return; }
    if (action === "close-modal") { modal.close(); return; }
    if (action === "fill-login") { document.querySelector("#login-email").value = element.dataset.email; document.querySelector("#login-password").value = element.dataset.password; document.querySelector("#login-password").focus(); return; }
    if (action === "logout") { await request("/auth/logout", { method: "POST" }).catch(() => {}); session.user = null; db.student = null; location.hash = "#/dashboard"; render(); return; }
    if (action === "new-entry") { if (!isStaff()) return; entryForm(); return; }
    if (action === "new-student") { if (!isStaff()) return; studentForm(); return; }
    if (action === "new-account") { if (!canAdmin()) return; modal.dataset.studentId = element.dataset.id; accountForm(element.dataset.id); modal.dataset.studentId = element.dataset.id; return; }
    if (action === "new-term") { if (!isStaff()) return; termForm(); return; }
    if (action === "view-student") { viewedStudentId = element.dataset.id; route = "/student/preview"; location.hash = `#${route}`; render(); return; }
    if (action === "back-students") { route = "/admin/students"; location.hash = `#${route}`; render(); return; }
    if (["save-entry", "save-student", "save-account", "save-term"].includes(action)) { element.disabled = true; await submitAction(action); return; }
  } catch (error) { showToast(error.message || "Could not complete this action."); const submit = modal.querySelector('button[type="submit"]'); if (submit) submit.disabled = false; }
}

window.addEventListener("hashchange", () => { route = location.hash.slice(1) || "/dashboard"; query = ""; render(); });
document.addEventListener("click", event => { const button = event.target.closest("[data-action]"); if (button) { event.preventDefault(); act(button.dataset.action, button); } else if (event.target === modal) modal.close(); });
document.addEventListener("change", event => {
  if (event.target.id === "entry-type" || event.target.id === "entry-student") updateEntryForm();
  if (event.target.id === "entry-invoice") { const invoice = db.invoices.find(i => i.id === event.target.value); if (invoice) modal.querySelector("#entry-amount").max = ((invoice.totalCents - (invoice.paidCents || 0)) / 100).toFixed(2); }
});
document.addEventListener("input", event => {
  if (event.target.id === "search-students") { query = event.target.value; const rows = db.students.filter(s => `${fullName(s)} ${s.studentNumber} ${s.programme || ""} ${s.cohort || ""}`.toLowerCase().includes(query.toLowerCase())); document.querySelector("#student-table").innerHTML = studentRows(rows); }
  if (event.target.id === "search-ledger") { query = event.target.value; const rows = entries().filter(e => `${fullName(studentFor(e.studentId))} ${studentFor(e.studentId)?.studentNumber} ${e.description} ${e.reference}`.toLowerCase().includes(query.toLowerCase())); const panel = document.querySelector(".card.panel"); if (panel) { const table = panel.querySelector(".tablewrap"); if (table) table.outerHTML = entryTable(rows, true); else panel.insertAdjacentHTML("beforeend", entryTable(rows, true)); } }
});
document.addEventListener("submit", async event => {
  if (event.target.id === "login-form") {
    event.preventDefault(); const fd = new FormData(event.target), button = event.target.querySelector("button[type=submit]"); button.disabled = true;
    try { const result = await request("/auth/login", { method: "POST", body: { email: fd.get("email"), password: fd.get("password") } }); session.user = result.user; if (!session.user.mustChangePassword) await loadData(); route = "/dashboard"; location.hash = "#/dashboard"; render(); }
    catch (error) { loginView(error.message); }
    return;
  }
  if (event.target.id === "password-form") {
    event.preventDefault(); const fd = new FormData(event.target);
    try { await request("/auth/change-password", { method: "POST", body: { currentPassword: fd.get("currentPassword"), newPassword: fd.get("newPassword") } }); session.user = null; render(); showToast("Password changed. Sign in with your new password."); }
    catch (error) { showToast(error.message); }
    return;
  }
  if (event.target.id === "modal-form") { event.preventDefault(); const button = event.submitter; if (button?.dataset.action) await act(button.dataset.action, button); }
});

(async function init() {
  const theme = localStorage.getItem("student-billing:theme"); if (theme) document.documentElement.dataset.theme = theme;
  loginView();
  try {
    const { user } = await request("/auth/me"); session.user = user;
    if (!user.mustChangePassword) await loadData();
    render();
  } catch (error) {
    if (!String(error.message).includes("Sign in") && !String(error.message).includes("session has expired")) loginView(`Backend connection failed: ${error.message}. Confirm the API is running at localhost:3001.`);
  }
})();
