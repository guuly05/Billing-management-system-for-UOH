"use strict";

const API = "http://localhost:3001/api";
const CONFIG = { name: "University of Hargeisa", currency: "USD", locale: "en-US" };
const app = document.querySelector("#app");
const modal = document.querySelector("#modal");
const session = { user: null };
const db = { student: null, students: [], invoices: [], payments: [], terms: [] };
const ui = { collapsed: localStorage.getItem("student-billing:sidebar") === "1", loading: true, error: "" };
const animatedCounters = new Set();
let counterObserver = null;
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
const ICONS = {
  dashboard: '<rect width="7" height="9" x="3" y="3" rx="1"/><rect width="7" height="5" x="14" y="3" rx="1"/><rect width="7" height="9" x="14" y="12" rx="1"/><rect width="7" height="5" x="3" y="16" rx="1"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  receipt: '<path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z"/><path d="M14 8H8"/><path d="M16 12H8"/><path d="M16 16H8"/>',
  settings: '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
  wallet: '<path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1"/><path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4"/>',
  history: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/>',
  clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
  alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  shield: '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/>',
  file: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/>',
  trend: '<polyline points="22 7 13.5 15.5 8.5 10.5 2 17"/><polyline points="16 7 22 7 22 13"/>',
  chevron: '<path d="m15 18-6-6 6-6"/>',
  panel: '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" x2="9" y1="12" y2="12"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>',
  moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
  plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
  chart: '<path d="M3 3v16a2 2 0 0 0 2 2h16"/><path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  arrow: '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>'
};
function icon(name, size = 18) {
  return `<svg class="icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ""}</svg>`;
}
function formatCounter(value, format, target = value) {
  if (format === "currency") {
    const decimals = Math.round(target) % 100 === 0 ? 0 : 2;
    return new Intl.NumberFormat(CONFIG.locale, { style: "currency", currency: CONFIG.currency, minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format((value || 0) / 100);
  }
  if (format === "percent") return `${Math.round(value || 0)}%`;
  if (format === "decimal") return new Intl.NumberFormat(CONFIG.locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(value || 0);
  return new Intl.NumberFormat(CONFIG.locale, { maximumFractionDigits: 0 }).format(Math.round(value || 0));
}
function counter(rawValue, format = "integer", key = "") {
  const finalText = formatCounter(rawValue, format, rawValue);
  const counterKey = `${key}:${format}:${rawValue}`;
  const reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduced || animatedCounters.has(counterKey)) {
    animatedCounters.add(counterKey);
    return `<span class="counter" data-counter="${rawValue}" data-format="${format}" data-counter-key="${esc(counterKey)}" data-animated="true">${esc(finalText)}</span>`;
  }
  return `<span class="counter" data-counter="${rawValue}" data-format="${format}" data-counter-key="${esc(counterKey)}" aria-label="${esc(finalText)}">${esc(finalText)}</span>`;
}
function stat(label, rawValue, note, iconName, opts = {}) {
  const { format = "integer", hoverable = false, staticText = null, key = label } = opts;
  const content = staticText !== null ? esc(staticText) : counter(rawValue, format, key);
  return `<article class="card stat${hoverable ? " stat-hover" : ""}"><div class="statlabel"><span>${label}</span><span class="stat-icon" aria-hidden="true">${icon(iconName, 16)}</span></div><div class="statvalue">${content}</div><div class="statnote">${note}</div></article>`;
}
function title(heading, description, action = "") { return `<div class="pagehead"><div><h1>${heading}</h1><p>${description}</p></div>${action}</div>`; }
function tableRegion(content, label) { return `<div class="tablewrap" role="region" aria-label="${esc(label)}" tabindex="0">${content}</div>`; }
function srOnly(text) { return `<span class="sr-only">${esc(text)}</span>`; }
/* Reusable skeleton primitives (shimmer, reduced-motion safe) */
function skeletonBlock(width = "100%", height = 12, className = "") {
  return `<span class="skeleton ${className}" style="width:${width};height:${height}px" aria-hidden="true"></span>`;
}
function skeletonLine(widths = ["55%", "85%", "40%"]) { return `<div class="skeleton-lines">${widths.map(w => skeletonBlock(w, 12)).join("")}</div>`; }
function skeletonStatCard() {
  return `<div class="card stat skeleton-card" aria-hidden="true"><div class="skeleton-row-between">${skeletonBlock("38%", 12)}${skeletonBlock("30px", 30, "skeleton-round")}</div>${skeletonBlock("56%", 26)}${skeletonBlock("68%", 11)}</div>`;
}
function skeletonPanel(title = true, lines = 3) {
  return `<section class="card panel skeleton-panel" aria-hidden="true">${title ? `<div class="skeleton-row-between">${skeletonBlock("150px", 16)}${skeletonBlock("72px", 28, "skeleton-pill")}</div>` : ""}<div class="skeleton-lines">${Array.from({ length: lines }, (_, i) => skeletonBlock(i === lines - 1 ? "62%" : "100%", 12)).join("")}</div></section>`;
}
function skeletonChart() {
  return `<section class="card panel skeleton-panel" aria-hidden="true"><div class="skeleton-row-between">${skeletonBlock("170px", 16)}${skeletonBlock("62px", 24, "skeleton-pill")}</div><div class="skeleton-chart">${Array.from({ length: 4 }, () => `<div class="skeleton-bar-row">${skeletonBlock("72px", 12)}${skeletonBlock("100%", 16, "skeleton-round")}</div>`).join("")}</div></section>`;
}
function skeletonTable(rows = 6, cols = 5) {
  return `<div class="tablewrap" aria-hidden="true"><table class="skeleton-table"><thead><tr>${Array.from({ length: cols }, () => `<th>${skeletonBlock("66%", 11)}</th>`).join("")}</tr></thead><tbody>${Array.from({ length: rows }, () => `<tr>${Array.from({ length: cols }, (_, i) => `<td>${skeletonBlock(i === 0 ? "84%" : i === cols - 1 ? "54%" : "68%", 12)}${i === 0 ? skeletonBlock("48%", 9) : ""}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
}
function skeletonDashboardView() {
  return `<div class="dashboard-skeleton" role="status" aria-live="polite" aria-label="Loading billing dashboard">${srOnly("Loading billing dashboard…")}
    <div class="skeleton-pagehead">${skeletonBlock("190px", 26)}${skeletonBlock("300px", 13)}</div>
    <div class="stats">${Array.from({ length: 4 }, skeletonStatCard).join("")}</div>
    <div class="insight-strip">${Array.from({ length: 4 }, () => `<div class="card insight skeleton-card" aria-hidden="true"><span class="skeleton skeleton-round" style="width:36px;height:36px"></span><div class="skeleton-lines">${skeletonBlock("64%", 10)}${skeletonBlock("48%", 18)}${skeletonBlock("76%", 9)}</div></div>`).join("")}</div>
    <div class="charts-grid"><section class="card panel skeleton-panel" aria-hidden="true"><div class="skeleton-row-between">${skeletonBlock("190px", 16)}${skeletonBlock("72px", 24, "skeleton-pill")}</div><div class="skeleton-chart">${Array.from({ length: 4 }, () => `<div class="skeleton-bar-row">${skeletonBlock("72px", 12)}${skeletonBlock("100%", 16, "skeleton-round")}</div>`).join("")}</div></section>${skeletonPanel(false, 2)}</div>
    <div class="grid2">${skeletonPanel(true, 4)}${skeletonPanel(true, 4)}</div>
    <section class="card panel skeleton-panel" aria-hidden="true"><div class="skeleton-row-between">${skeletonBlock("180px", 16)}${skeletonBlock("78px", 28, "skeleton-pill")}</div>${skeletonTable(5, 5)}</section>
  </div>`;
}
function skeletonAuthView() {
  return `<main class="auth-page"><div class="auth-center"><section class="auth-card skeleton-auth" role="status" aria-live="polite" aria-label="Checking your session">${srOnly("Checking your session…")}<div class="skeleton-row-between">${skeletonBlock("140px", 26)}${skeletonBlock("70px", 26, "skeleton-pill")}</div><div class="skeleton-auth-lines">${skeletonBlock("58%", 22)}${skeletonBlock("82%", 12)}${skeletonBlock("100%", 38, "skeleton-round")}${skeletonBlock("100%", 38, "skeleton-round")}${skeletonBlock("100%", 38, "skeleton-round")}${skeletonBlock("100%", 38, "skeleton-round")}</div></section></div></main>`;
}
function errorStateView(message) {
  return `<div class="error-state card" role="alert"><span class="error-state-icon" aria-hidden="true">${icon("alert", 22)}</span><div><h2>We couldn’t load the dashboard</h2><p>${esc(message)}</p><div class="actions"><button class="btn primary" data-action="retry-load">Try again</button><a class="btn" href="#/privacy">Privacy policy</a></div></div></div>`;
}
function easeOutCubic(t) { return 1 - Math.pow(1 - t, 3); }
function easeInOutQuad(t) { return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }
function animateCounter(el) {
  if (el.dataset.animated === "true") return;
  const target = Number(el.dataset.counter), format = el.dataset.format, key = el.dataset.counterKey;
  const finish = () => { el.textContent = formatCounter(target, format, target); el.dataset.animated = "true"; animatedCounters.add(key); };
  const reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduced || !Number.isFinite(target)) { finish(); return; }
  animatedCounters.add(key);
  const scale = format === "currency" ? 100 : 1;
  const tail = 1000 * scale;
  const hasTail = target > tail;
  const base = hasTail ? target - tail : 0;
  const duration = hasTail ? 1600 : 1100;
  const startTime = performance.now();
  const tick = now => {
    const p = Math.min(1, (now - startTime) / duration);
    let value;
    if (hasTail) {
      if (p < 0.5) value = base * easeInOutQuad(p / 0.5);
      else value = base + (target - base) * easeOutCubic((p - 0.5) / 0.5);
    } else {
      value = target * easeOutCubic(p);
    }
    if (p >= 1) { finish(); return; }
    el.textContent = formatCounter(value, format, target);
    requestAnimationFrame(tick);
  };
  el.textContent = formatCounter(0, format, target);
  requestAnimationFrame(tick);
}
function initCounters() {
  if (counterObserver) { counterObserver.disconnect(); counterObserver = null; }
  const els = Array.from(document.querySelectorAll(".counter:not([data-animated='true'])"));
  if (!els.length) return;
  const reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduced || !("IntersectionObserver" in window)) {
    els.forEach(el => { el.textContent = formatCounter(Number(el.dataset.counter), el.dataset.format, Number(el.dataset.counter)); el.dataset.animated = "true"; animatedCounters.add(el.dataset.counterKey); });
    return;
  }
  counterObserver = new IntersectionObserver(entries => {
    entries.forEach(entry => { if (entry.isIntersecting) { counterObserver.unobserve(entry.target); animateCounter(entry.target); } });
  }, { threshold: 0.2 });
  els.forEach(el => { el.textContent = formatCounter(0, el.dataset.format, Number(el.dataset.counter)); counterObserver.observe(el); });
}
function navItems() {
  return isStaff()
    ? [["/dashboard", "dashboard", "Overview"], ["/admin/students", "users", "Students"], ["/admin/ledger", "receipt", "Billing ledger"], ["/settings", "settings", "Settings"]]
    : [["/dashboard", "dashboard", "My account"], ["/student/history", "history", "Payment history"]];
}
function sidebar() {
  const name = isStaff() ? session.user.email : fullName(db.student) || session.user.email;
  const collapsed = ui.collapsed;
  const base = route.split("?")[0];
  return `<aside class="sidebar${collapsed ? " collapsed" : ""}" id="sidebar" aria-label="Sidebar navigation">
    <a class="brand" href="#/dashboard" aria-label="${esc(CONFIG.name)} — go to dashboard"><span class="brandmark" aria-hidden="true">UoH</span><span class="brand-text">${esc(CONFIG.name)}</span></a>
    <button class="sidebar-toggle" type="button" data-action="collapse-sidebar" aria-label="${collapsed ? "Expand sidebar" : "Collapse sidebar"}" aria-expanded="${collapsed ? "false" : "true"}" aria-controls="sidebar" title="${collapsed ? "Expand sidebar" : "Collapse sidebar"}">${icon("chevron", 15)}</button>
    <div class="navlabel" id="nav-label">Workspace</div>
    <nav class="nav" aria-labelledby="nav-label">${navItems().map(([path, ico, label]) => `<a href="#${path}" class="${base === path ? "active" : ""}" title="${label}"${base === path ? ' aria-current="page"' : ""}><span class="navicon" aria-hidden="true">${icon(ico, 18)}</span><span class="nav-text">${label}</span></a>`).join("")}</nav>
    <div class="sidebottom">
      <div class="prototype">Live · connected to billing API</div>
      <div class="profile" aria-label="Signed in as ${esc(name)}, ${esc(css(session.user.role))}"><span class="avatar" aria-hidden="true">${initials(name)}</span><span class="profile-text"><b>${esc(name)}</b><small>${css(session.user.role)}</small></span></div>
      <nav class="legal-links" aria-label="Legal"><a href="#/privacy">Privacy</a><span aria-hidden="true">·</span><a href="#/terms">Terms</a></nav>
    </div>
  </aside>`;
}
function topbar() {
  const base = route.split("?")[0];
  const label = navItems().find(item => item[0] === base)?.[2] || (base === "/student/preview" ? "Student account" : base === "/privacy" ? "Privacy policy" : base === "/terms" ? "Terms & conditions" : "Overview");
  const dark = document.documentElement.dataset.theme === "dark";
  return `<header class="topbar">
    <div class="actions"><button class="iconbtn menu-btn" type="button" data-action="menu" aria-label="Open navigation" aria-controls="sidebar" aria-expanded="false">☰</button><button class="iconbtn collapse-btn" type="button" data-action="collapse-sidebar" aria-label="${ui.collapsed ? "Expand sidebar" : "Collapse sidebar"}" aria-expanded="${ui.collapsed ? "false" : "true"}" aria-controls="sidebar" title="${ui.collapsed ? "Expand sidebar" : "Collapse sidebar"}">${icon("panel", 18)}</button><nav class="crumbs" aria-label="Breadcrumb"><span class="crumb-root">${esc(CONFIG.name)}</span><span class="crumb-sep" aria-hidden="true">/</span><span class="crumb-current" aria-current="page">${esc(label)}</span></nav></div>
    <div class="topright"><span class="topbar-user">${esc(session.user.email)}</span><button class="iconbtn" type="button" data-action="theme" aria-label="Switch to ${dark ? "light" : "dark"} theme" title="Switch to ${dark ? "light" : "dark"} theme">${icon(dark ? "sun" : "moon", 17)}</button><button class="btn small" type="button" data-action="logout">${icon("logout", 15)}<span>Sign out</span></button></div>
  </header>`;
}
function shell(content) {
  app.innerHTML = `<a class="skip-link" href="#main-content">Skip to main content</a><div class="shell${ui.collapsed ? " sidebar-collapsed" : ""}">${sidebar()}<div class="main">${topbar()}<main class="content" id="main-content" tabindex="-1">${content}</main></div></div>`;
}
const demoAccounts = [
  { role: "Finance admin", name: "Finance admin", sub: "Administrator", email: "finance.admin@uoh.demo", password: "UohDemoAdmin2026!" },
  { role: "Registrar", name: "Registrar", sub: "Registrar", email: "registrar@uoh.demo", password: "UohDemoRegistrar2026!" },
  { role: "Student", name: "Amira Hassan", sub: "Student", email: "amira.student@uoh.demo", password: "UohDemoAmira2026!" },
  { role: "Student", name: "Yusuf Ali", sub: "Student", email: "yusuf.student@uoh.demo", password: "UohDemoYusuf2026!" }
];
function authDecor() {
  return `<div class="auth-bg" aria-hidden="true"><div class="auth-grid"></div><span class="orb orb-1"></span><span class="orb orb-2"></span></div>`;
}
function loginView(message = "") {
  const hasError = Boolean(message);
  app.innerHTML = `<main class="auth-page">${authDecor()}
    <div class="auth-center">
      <section class="auth-card" aria-labelledby="login-title">
        <div class="brand auth-brand"><span class="brandmark" aria-hidden="true">UoH</span><span>${esc(CONFIG.name)}</span></div>
        <div class="auth-card-head"><p class="eyebrow">STUDENT BILLING PORTAL</p><h1 id="login-title">Sign in to your account</h1><p class="muted">Enter your university credentials or pick a local demo account.</p></div>
        <div id="login-error-slot" aria-live="assertive">${hasError ? `<div class="form-error" id="login-error" role="alert">${icon("alert", 16)}<span>${esc(message)}</span></div>` : ""}</div>
        <form id="login-form" novalidate>
          <div class="field"><label for="login-email">University email</label><input class="input" name="email" id="login-email" type="email" autocomplete="username" placeholder="name@uoh.edu.so" required ${hasError ? 'aria-invalid="true" aria-describedby="login-error"' : ""}></div>
          <div class="field"><label for="login-password">Password</label><input class="input" name="password" id="login-password" type="password" autocomplete="current-password" placeholder="Enter your password" required ${hasError ? 'aria-invalid="true" aria-describedby="login-error"' : ""}></div>
          <button class="btn primary auth-submit" type="submit">Sign in ${icon("arrow", 16)}</button>
        </form>
        <details class="demo-access">
          <summary>Use a demo account</summary>
          <p class="demo-hint">Local preview only. Select an account to fill the form.</p>
          <div class="demo-buttons-compact">${demoAccounts.map(a => `<button type="button" class="demo-pill" data-action="fill-login" data-email="${a.email}" data-password="${a.password}" data-label="${esc(a.name)}" aria-label="Fill credentials for ${esc(a.role)} demo account: ${esc(a.name)}"><b>${esc(a.name)}</b><small>${esc(a.sub)}</small></button>`).join("")}</div>
        </details>
        <div class="auth-footer"><small>Demo credentials are for local preview only.</small><nav class="legal-links" aria-label="Legal"><a href="#/privacy">Privacy policy</a><span aria-hidden="true">·</span><a href="#/terms">Terms &amp; conditions</a></nav></div>
      </section>
    </div>
  </main>`;
}
function passwordChangeView() {
  app.innerHTML = `<main class="auth-page">${authDecor()}<div class="auth-center"><section class="auth-card" aria-labelledby="password-title"><div class="brand auth-brand"><span class="brandmark" aria-hidden="true">UoH</span><span>${esc(CONFIG.name)}</span></div><h1 id="password-title">Choose a new password</h1><p class="muted">Your temporary password must be replaced with a new password of at least 14 characters.</p><form id="password-form"><div class="field"><label for="current-password">Temporary password</label><input class="input" id="current-password" name="currentPassword" type="password" autocomplete="current-password" required></div><div class="field"><label for="new-password">New password</label><input class="input" id="new-password" name="newPassword" type="password" minlength="14" autocomplete="new-password" aria-describedby="password-help" required></div><small id="password-help" class="muted">Use at least 14 characters.</small><button class="btn primary auth-submit" type="submit">Update password</button></form><button class="btn auth-signout" type="button" data-action="logout">Sign out</button></section></div></main>`;
}
function daysOverdue(dueAt) {
  const d = Math.max(0, Math.floor((new Date(`${today()}T00:00:00Z`) - new Date(`${day(dueAt)}T00:00:00Z`)) / 86400000));
  return d;
}
function studentDashboard(studentId = session.user.studentId) {
  const s = studentFor(studentId) || (studentId === session.user.studentId ? db.student : null), b = balance(s?.id), recent = entries(s?.id);
  const displayName = fullName(s) || session.user.email, next = db.invoices.filter(i => i.status === "ISSUED" && i.studentId === s?.id && (i.paidCents || 0) < i.totalCents).sort((a, b) => day(a.dueAt).localeCompare(day(b.dueAt)))[0];
  const accountId = s?.studentNumber || "Student portal";
  const pct = b.total ? Math.round(b.paid / b.total * 100) : 0;
  return `${title(`Good day, ${esc(displayName.split(" ")[0])}`, `${esc(s?.programme || "Student")} · Student ID ${esc(accountId)}`, isStaff() ? `<button class="btn" data-action="back-students">← Back to students</button>` : "")}
  <section class="card studenthero"><div><small class="muted">Current balance due</small><div class="balancebig">${money(b.balance)}</div><div class="hero-meta"><span>Total charges<strong>${money(b.total)}</strong></span><span>Paid so far<strong>${money(b.paid)}</strong></span>${b.overdue ? `<span style="color:var(--danger)">Overdue<strong>${money(b.overdue)}</strong></span>` : ""}</div></div><div class="hero-side"><span class="badge ${b.balance ? b.overdue ? "overdue" : "due" : "paid"}">${b.balance ? b.overdue ? "Overdue" : "Due" : "Paid in full"}</span><div class="hero-progress"><div class="mini-progress"><i style="width:${pct}%"></i></div><small>${pct}% of charges paid</small></div></div></section>
  <div class="stats">${stat("Total billed", b.total, "Issued invoices", "receipt", { format: "currency", hoverable: true, key: "student-total" })}${stat("Payments made", b.paid, "Posted payments", "wallet", { format: "currency", key: "student-paid" })}${stat("Balance due", b.balance, b.overdue ? `${money(b.overdue)} overdue` : "Remaining balance", "clock", { format: "currency", key: "student-balance" })}${stat("Next due date", 0, next?.term?.name || "Upcoming invoice", "chart", { staticText: next ? date(next.dueAt) : "None", key: "student-next" })}</div>
  <div class="grid2"><section class="card panel"><div class="panelhead"><div><h2>Recent activity</h2><small>Invoices and payments on this account</small></div>${isStaff() ? "" : `<a class="btn small" href="#/student/history">View history</a>`}</div>${entryTable(recent.slice(0, 8))}</section>
  <section class="card panel chart-panel"><div class="panelhead"><div><h2>Account breakdown</h2><small>Paid vs outstanding balance</small></div></div><div id="student-chart" class="chart-mount chart-sm"></div><div class="chart-legend-note"><span><i class="dot-paid"></i> Paid ${money(b.paid)}</span><span><i class="dot-due"></i> Outstanding ${money(b.balance)}</span></div></section></div>`;
}
function adminDashboard() {
  const allEntries = entries(), students = db.students, invoices = db.invoices.filter(i => i.status === "ISSUED");
  const charges = invoices.reduce((sum, i) => sum + i.totalCents, 0);
  const payments = db.payments.filter(p => p.status === "POSTED").reduce((sum, p) => sum + p.amountCents, 0);
  const outstanding = students.reduce((sum, s) => sum + balance(s.id).balance, 0);
  const overdue = students.reduce((sum, s) => sum + balance(s.id).overdue, 0);
  const collectionRate = charges ? Math.min(100, Math.round(payments / charges * 100)) : 0;
  const overdueRate = outstanding ? Math.min(100, Math.round(overdue / outstanding * 100)) : 0;
  const paidFull = students.filter(s => balance(s.id).total > 0 && balance(s.id).balance === 0).length;
  const withBalance = students.filter(s => balance(s.id).balance > 0).length;
  const avgBalance = withBalance ? Math.round(outstanding / withBalance) : 0;
  const overdueStudents = students.map(s => { const b = balance(s.id); const open = invoices.filter(i => i.studentId === s.id && i.totalCents > (i.paidCents || 0) && day(i.dueAt) < today()); const oldest = open.sort((a, b2) => day(a.dueAt).localeCompare(day(b2.dueAt)))[0]; return { s, b, days: oldest ? daysOverdue(oldest.dueAt) : 0 }; }).filter(x => x.b.overdue > 0).sort((a, b) => b.b.overdue - a.b.overdue);
  const buckets = { current: 0, d30: 0, d60: 0, d90: 0 };
  for (const inv of invoices) {
    const rem = Math.max(0, inv.totalCents - (inv.paidCents || 0)); if (!rem) continue;
    if (day(inv.dueAt) >= today()) buckets.current += rem;
    else { const dd = daysOverdue(inv.dueAt); if (dd <= 30) buckets.d30 += rem; else if (dd <= 60) buckets.d60 += rem; else buckets.d90 += rem; }
  }
  const agingMax = Math.max(1, buckets.current, buckets.d30, buckets.d60, buckets.d90);
  const aging = [["Current (not yet due)", buckets.current, "current"], ["1–30 days overdue", buckets.d30, "warn"], ["31–60 days overdue", buckets.d60, "warn2"], ["60+ days overdue", buckets.d90, "danger"]];
  const needsList = overdueStudents.slice(0, 4).map(({ s, b, days }) => `<article class="attention-item">
      <div class="attention-main"><span class="avatar">${initials(fullName(s))}</span><div class="attention-id"><b>${esc(fullName(s))}</b><small>${esc(s.studentNumber)} · ${esc(s.programme || "—")}</small></div></div>
      <div class="attention-status"><span class="badge overdue">${days ? `${days} day${days === 1 ? "" : "s"} overdue` : "Overdue"}</span><strong>${money(b.overdue)}</strong></div>
      <button class="btn small" data-action="view-student" data-id="${esc(s.id)}">Review ${icon("chevron", 14)}</button>
    </article>`).join("");
  return `${title("Billing overview", "Live balances, invoices, and collections.", `<button class="btn primary" data-action="new-entry">${icon("plus", 16)} Create invoice or record payment</button>`)}
  <div class="stats">${stat("Students", students.length, `${withBalance} with an open balance`, "users", { hoverable: true, key: "admin-students" })}${stat("Total billed", charges, "Issued invoices", "receipt", { format: "currency", key: "admin-billed" })}${stat("Payments received", payments, "Posted payments", "wallet", { format: "currency", key: "admin-payments" })}${stat("Outstanding", outstanding, `${money(overdue)} overdue`, "alert", { format: "currency", key: "admin-outstanding" })}</div>
  <div class="insight-strip">
    <article class="card insight"><span class="insight-icon blue" aria-hidden="true">${icon("trend", 18)}</span><div><small>Collection rate</small><strong>${counter(collectionRate, "percent", "insight-rate")}</strong><div class="mini-progress" aria-hidden="true"><i style="width:${collectionRate}%"></i></div></div></article>
    <article class="card insight"><span class="insight-icon red" aria-hidden="true">${icon("alert", 18)}</span><div><small>Overdue exposure</small><strong>${counter(overdue, "currency", "insight-overdue")}</strong><span class="insight-note">${overdueRate}% of outstanding</span></div></article>
    <article class="card insight"><span class="insight-icon green" aria-hidden="true">${icon("check", 18)}</span><div><small>Accounts settled</small><strong>${paidFull} / ${students.length}</strong><span class="insight-note">Paid in full</span></div></article>
    <article class="card insight"><span class="insight-icon amber" aria-hidden="true">${icon("chart", 18)}</span><div><small>Average open balance</small><strong>${counter(avgBalance, "currency", "insight-average")}</strong><span class="insight-note">Across ${withBalance} students</span></div></article>
  </div>
  <div class="charts-grid">
    <section class="card panel chart-panel"><div class="panelhead"><div><h2>Outstanding by student</h2><small>Top balances, sorted by amount outstanding</small></div>${students.length > 4 ? `<a class="btn small" href="#/admin/students">View all ${icon("arrow", 14)}</a>` : ""}</div><div id="outstanding-chart" class="chart-mount"></div></section>
    <section class="card panel chart-panel"><div class="panelhead"><div><h2>Collection mix</h2><small>How billed funds are distributed</small></div></div><div id="payment-mix-chart" class="chart-mount chart-sm"></div><div class="chart-legend-note"><span><i class="dot-paid"></i> Collected ${money(payments)}</span><span><i class="dot-current"></i> Current ${money(buckets.current)}</span><span><i class="dot-due"></i> Overdue ${money(overdue)}</span></div></section>
  </div>
  <div class="grid2">
    <section class="card panel attention-panel"><div class="panelhead"><div class="attention-heading"><span class="attention-icon">${icon("alert", 18)}</span><div><h2>Needs attention</h2><small>Students with overdue balances, prioritised by risk</small></div></div><span class="badge overdue">${overdueStudents.length} account${overdueStudents.length === 1 ? "" : "s"}</span></div><div class="attention-list">${needsList || `<div class="empty">${icon("check", 22)}<p>No overdue balances. All accounts are on track.</p></div>`}</div>${overdueStudents.length > 4 ? `<a class="attention-more" href="#/admin/students">View all ${overdueStudents.length} accounts ${icon("arrow", 14)}</a>` : ""}</section>
    <section class="card panel aging-panel"><div class="panelhead"><div><h2>Aging summary</h2><small>Outstanding balance by due-date window</small></div></div><div class="aging-list">${aging.map(([label, amount, tone]) => `<div class="aging-row"><div class="aging-label"><span>${label}</span><b>${money(amount)}</b></div><div class="aging-track"><div class="aging-fill ${tone}" style="width:${Math.max(2, amount / agingMax * 100)}%"></div></div></div>`).join("")}</div><div class="aging-foot"><span>${overdueStudents.length} students overdue</span><a href="#/admin/ledger" class="btn small">Open ledger ${icon("arrow", 14)}</a></div></section>
  </div>
  <section class="card panel"><div class="panelhead"><div><h2>Recent billing activity</h2><small>Latest entries from the database</small></div><a class="btn small" href="#/admin/ledger">Open ledger ${icon("arrow", 14)}</a></div>${entryTable(allEntries.slice(0, 10), true)}</section>`;
}
function entryTable(rows, staff = false) {
  if (!rows.length) return `<div class="empty">${icon("receipt", 22)}<p>No billing records yet.</p></div>`;
  return `${tableRegion(`<table><caption class="sr-only">${staff ? "Billing activity for all students" : "Billing activity"}</caption><thead><tr>${staff ? '<th scope="col">Student</th>' : ""}<th scope="col">Description</th><th scope="col">${staff ? "Due / received" : "Due / paid"}</th><th scope="col">Type / status</th><th scope="col" style="text-align:right">Amount</th></tr></thead><tbody>${rows.map(entry => {
    const student = studentFor(entry.studentId), state = status(entry), isPayment = entry.type === "payment";
    const stateLabel = isPayment ? (entry.paymentStatus === "REVERSED" ? "reversed" : "paid") : state;
    const typeLabel = isPayment ? "Payment" : "Invoice";
    const meta = isPayment ? `${entry.method}${entry.reference ? ` · ${entry.reference}` : ""}` : `${entry.reference}${entry.term ? ` · ${entry.term}` : " · Invoice"}`;
    const detail = isPayment ? (entry.paymentStatus === "REVERSED" ? "Reversed" : "Posted") : state === "overdue" ? "Past due" : state === "partial" ? "Part paid" : state === "paid" ? "Settled" : "Open";
    return `<tr>${staff ? `<td><div class="person"><span class="avatar">${initials(fullName(student))}</span><span><b>${esc(fullName(student) || "Student")}</b><br><small>${esc(student?.studentNumber)}</small></span></div></td>` : ""}<td><div class="entry-desc"><b>${esc(entry.description)}</b><small>${esc(meta)}</small></div></td><td class="date-cell">${date(entry.date)}</td><td><div class="entry-type ${isPayment ? "is-payment" : "is-invoice"}"><span class="type-icon">${icon(isPayment ? "wallet" : "receipt", 15)}</span><div class="type-copy"><span class="type-label">${typeLabel}</span><div class="type-status">${badge(stateLabel)}<small>${detail}</small></div></div></div></td><td class="amount-cell ${isPayment ? "is-credit" : "is-charge"}">${isPayment ? "−" : "+"}${money(entry.amountCents)}</td></tr>`;
  }).join("")}</tbody></table>`, staff ? "Billing activity table" : "Billing records table")}`;
}
function historyView() { return `${title("Payment history", "Your invoices and recorded payments.")}<section class="card panel"><div class="panelhead"><div><h2>${esc(fullName(db.student))} · ${esc(db.student?.studentNumber)}</h2><small>Records loaded from the billing database</small></div></div>${entryTable(entries(session.user.studentId))}</section>`; }
function studentRows(rows) {
  if (!rows.length) return `<div class="empty">No students found.</div>`;
  return `${tableRegion(`<table><caption class="sr-only">Student directory and balances</caption><thead><tr><th scope="col">Student</th><th scope="col">Student ID</th><th scope="col">Programme</th><th scope="col">Balance due</th><th scope="col">Portal</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead><tbody>${rows.map(s => { const b = balance(s.id); const name = fullName(s); return `<tr><td><div class="person"><span class="avatar" aria-hidden="true">${initials(name)}</span><b>${esc(name)}</b></div></td><td>${esc(s.studentNumber)}</td><td>${esc(s.programme || s.cohort || "—")}</td><td><b>${money(b.balance)}</b><br>${badge(b.balance ? b.overdue ? "overdue" : "due" : "paid")}</td><td>${s.userId ? `<span class="badge paid">Login active</span>` : `<span class="badge due">No login</span>`}</td><td class="actions"><button class="btn small" type="button" data-action="view-student" data-id="${esc(s.id)}" aria-label="View account for ${esc(name)}">View account</button>${canAdmin() && !s.userId ? `<button class="btn small" type="button" data-action="new-account" data-id="${esc(s.id)}" aria-label="Create login for ${esc(name)}">Create login</button>` : ""}</td></tr>`; }).join("")}</tbody></table>`, "Student directory table")}`;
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
  const activeTerms = db.terms.filter(t => t.status === "OPEN").length;
  const terms = db.terms.map(t => `<tr><td><div class="term-name"><span class="term-dot ${t.status === "OPEN" ? "open" : "closed"}" aria-hidden="true"></span><b>${esc(t.name)}</b></div></td><td><code class="code-chip">${esc(t.code)}</code></td><td>${date(t.startsOn)} – ${date(t.endsOn)}</td><td>${badge(t.status === "OPEN" ? "paid" : t.status === "CLOSED" ? "void" : "due")}</td></tr>`).join("");
  return `${title("Settings", "Manage your workspace, account, and academic terms.", `<button class="btn primary" data-action="new-term">${icon("plus", 16)} Add term</button>`)}
  <div class="settings-grid">
    <section class="card settings-card account-card">
      <div class="settings-card-head"><span class="settings-icon">${icon("users", 18)}</span><div><h2>Account</h2><small>Your signed-in profile and permissions</small></div></div>
      <div class="account-profile"><span class="avatar avatar-lg">${initials(session.user.email)}</span><div><b>${esc(session.user.email)}</b><span class="role-chip role-${session.user.role.toLowerCase()}">${esc(css(session.user.role))}</span></div></div>
      <dl class="meta-list"><div><dt>Email</dt><dd>${esc(session.user.email)}</dd></div><div><dt>Access level</dt><dd>${esc(css(session.user.role))}</dd></div><div><dt>Session</dt><dd>Authenticated via secure cookie</dd></div></dl>
    </section>
    <section class="card settings-card">
      <div class="settings-card-head"><span class="settings-icon">${icon("chart", 18)}</span><div><h2>Workspace</h2><small>Connected database summary</small></div></div>
      <div class="workspace-stats">
        <div><span class="ws-icon blue">${icon("users", 17)}</span><strong>${db.students.length}</strong><small>Students</small></div>
        <div><span class="ws-icon indigo">${icon("receipt", 17)}</span><strong>${db.invoices.length}</strong><small>Invoices</small></div>
        <div><span class="ws-icon green">${icon("wallet", 17)}</span><strong>${db.payments.length}</strong><small>Payments</small></div>
        <div><span class="ws-icon amber">${icon("clock", 17)}</span><strong>${activeTerms}</strong><small>Open terms</small></div>
      </div>
      <dl class="meta-list compact"><div><dt>Currency</dt><dd><code class="code-chip">${esc(CONFIG.currency)}</code></dd></div><div><dt>Backend</dt><dd><span class="status-live"><i></i> PostgreSQL connected</span></dd></div></dl>
    </section>
  </div>
  <section class="card panel settings-terms">
    <div class="panelhead"><div><h2>Academic terms</h2><small>Invoices can be issued only in an open term.</small></div>${activeTerms ? `<span class="badge paid">${activeTerms} open</span>` : `<span class="badge due">No open term</span>`}</div>
    ${terms ? tableRegion(`<table><caption class="sr-only">Academic terms</caption><thead><tr><th scope="col">Term</th><th scope="col">Code</th><th scope="col">Dates</th><th scope="col">Status</th></tr></thead><tbody>${terms}</tbody></table>`, "Academic terms table") : `<div class="empty">${icon("clock", 22)}<p>No terms created yet. Add a term to start invoicing.</p></div>`}
  </section>
  <section class="card panel settings-legal">
    <div class="panelhead"><div><h2>Policies & legal</h2><small>How this demo handles billing data and acceptable use.</small></div></div>
    <div class="legal-cards"><a class="legal-card" href="#/privacy"><span class="legal-ic">${icon("shield", 18)}</span><div><b>Privacy policy</b><small>What data is stored, how it is used, and your choices.</small></div>${icon("arrow", 16)}</a><a class="legal-card" href="#/terms"><span class="legal-ic">${icon("file", 18)}</span><div><b>Terms & conditions</b><small>Rules for using this local billing preview.</small></div>${icon("arrow", 16)}</a></div>
  </section>`;
}
function legalContent(kind, standalone = false) {
  const privacy = kind === "privacy";
  const updated = "December 2026";
  const inner = `<div class="legal-head"><span class="legal-badge">${icon(privacy ? "shield" : "file", 15)} ${privacy ? "Privacy" : "Legal"}</span><h1>${privacy ? "Privacy Policy" : "Terms & Conditions"}</h1><p class="muted">University of Hargeisa Student Billing · Demo preview · Last updated ${updated}</p></div>
    ${privacy ? `
      <section><h2>1. About this demo</h2><p>This Student Billing application is a local software demonstration for the University of Hargeisa. It is not an official university service and is not connected to real student records, banks, card networks, or mobile-money providers.</p></section>
      <section><h2>2. Information we store</h2><p>When you use the demo, the local PostgreSQL database stores account details (email and hashed password), student directory records, academic terms, invoices, payment records, allocations, and audit events. Demo accounts use shared preview credentials and must never be used for real information.</p></section>
      <section><h2>3. How information is used</h2><p>Data is used only to operate the demo screens: authenticating users, showing invoices and balances, applying payments to invoices, and recording billing actions. We do not sell data, run analytics or advertising, or transfer information to third parties.</p></section>
      <section><h2>4. Access and security</h2><p>Student accounts can view only their own linked records. Finance administrators and registrars can view the shared student directory and billing ledger. Passwords are hashed with Argon2, sessions use HTTP-only cookies, and the API enforces role checks server-side.</p></section>
      <section><h2>5. Cookies and local storage</h2><p>The application uses a secure session cookie to keep you signed in and browser local storage only for interface preferences such as light/dark mode and sidebar state.</p></section>
      <section><h2>6. Retention and your choices</h2><p>This demo stores data until the local database is reset or removed. You can sign out at any time. For real deployments, configure retention periods, backups, and access reviews before processing production records.</p></section>
      <section><h2>7. Contact</h2><p>Questions about this demonstration should be directed to the University of Hargeisa finance office. Do not submit real personal or payment information to this demo.</p></section>` : `
      <section><h2>1. Acceptance of terms</h2><p>This Student Billing application is provided as a software demonstration for the University of Hargeisa. By signing in or using any screen, you agree to these terms. If you do not agree, do not use the application.</p></section>
      <section><h2>2. Demo nature and no financial service</h2><p>The application records invoices and payments entered by staff for demonstration purposes. It does not charge cards, move money, or contact any bank or mobile-money provider. Figures shown are preview data and are not official student accounts.</p></section>
      <section><h2>3. Acceptable use</h2><p>You must use the demo only for evaluation and training. Do not enter real student records, real payment details, or confidential university information. Do not attempt to bypass role checks, disrupt the service, or access records belonging to other users.</p></section>
      <section><h2>4. Accounts and credentials</h2><p>Preview accounts are public and shared for local use only. Never reuse these credentials for real accounts. Administrators are responsible for replacing demo credentials and secrets before any non-local deployment.</p></section>
      <section><h2>5. Accuracy of billing records</h2><p>Invoices, payments, allocations, balances, and overdue amounts are computed from records in the local database. The demo is not a production accounting system and must not be relied on for financial decisions, billing disputes, or official statements.</p></section>
      <section><h2>6. Limitation of liability</h2><p>The demo is provided “as is” without warranties of any kind. The University of Hargeisa and its contributors are not liable for loss of data, billing errors, service interruptions, or misuse of the demonstration.</p></section>
      <section><h2>7. Changes and governing terms</h2><p>These terms may be updated as the demo evolves. Continued use after changes means you accept the updated terms. For production use, confirm university policies, applicable law, security requirements, and payment regulations.</p></section>`}`;
  if (!standalone) {
    return `${title(privacy ? "Privacy policy" : "Terms & conditions", `University of Hargeisa Student Billing · Last updated ${updated}`, `<a class="btn small" href="#/dashboard">${icon("chevron", 14)} Back to dashboard</a>`)}<article class="card panel legal-article">${inner}</article>`;
  }
  return `<main class="auth-page legal-shell">${authDecor()}<div class="legal-wrap"><article class="card legal-article">${inner}<div class="legal-actions"><a class="btn primary" href="#/dashboard">${icon("chevron", 14)} Back to sign in</a><a class="btn" href="#/terms">${icon("file", 15)} Terms & conditions</a><a class="btn" href="#/privacy">${icon("shield", 15)} Privacy policy</a></div></article></div></main>`;
}
function render() {
  const baseRoute = route.split("?")[0];
  if (baseRoute === "/privacy" || baseRoute === "/terms") {
    const kind = baseRoute === "/privacy" ? "privacy" : "terms";
    const standalone = !session.user || session.user.mustChangePassword;
    if (standalone) { app.innerHTML = legalContent(kind, true); return; }
    shell(legalContent(kind, false)); initCounters(); mountCharts(); return;
  }
  if (!session.user) {
    if (ui.loading) { app.innerHTML = skeletonAuthView(); return; }
    loginView(ui.error || "");
    return;
  }
  if (ui.loading) { shell(skeletonDashboardView()); return; }
  if (ui.error) { shell(errorStateView(ui.error)); return; }
  if (session.user.mustChangePassword) { passwordChangeView(); return; }
  if (!db.student && session.user.role === "STUDENT") { app.innerHTML = `<main class="auth-page"><div class="auth-center"><section class="auth-card"><h1>No student record is linked</h1><p>Please contact the registrar.</p><button class="btn" type="button" data-action="logout">Sign out</button></section></div></main>`; return; }
  if (!isStaff() && baseRoute.startsWith("/admin")) route = "/dashboard";
  const views = { "/dashboard": () => isStaff() ? adminDashboard() : studentDashboard(), "/student/preview": () => studentDashboard(viewedStudentId), "/student/history": historyView, "/admin/students": studentsView, "/admin/ledger": ledgerView, "/settings": settingsView };
  shell((views[baseRoute] || (() => isStaff() ? adminDashboard() : studentDashboard()))());
  initCounters();
  mountCharts();
}
async function bootstrap() {
  ui.loading = true; ui.error = "";
  render();
  try {
    const { user } = await request("/auth/me");
    session.user = user;
    if (!user.mustChangePassword) await loadData();
    ui.loading = false;
    render();
  } catch (error) {
    ui.loading = false;
    const message = String(error.message || "Connection failed");
    if (message.includes("Sign in") || message.includes("session has expired")) { session.user = null; ui.error = ""; render(); }
    else { session.user = null; ui.error = `We could not reach the billing API. Confirm the server is running at localhost:3001. (${message})`; render(); }
  }
}
let chartRoots = [];
function chartTheme() {
  const dark = document.documentElement.dataset.theme === "dark";
  return {
    dark, blue: dark ? "#60a5fa" : "#2563eb", blueSoft: dark ? "#1e3a5f" : "#bfdbfe",
    green: dark ? "#34d399" : "#10b981", greenSoft: dark ? "#064e3b" : "#a7f3d0",
    amber: dark ? "#fbbf24" : "#f59e0b", red: dark ? "#f87171" : "#dc2626",
    grid: dark ? "rgba(255,255,255,.08)" : "#e2e8f0", text: dark ? "#94a3b8" : "#64748b",
    tooltipBg: dark ? "#1e293b" : "#ffffff", tooltipBorder: dark ? "rgba(255,255,255,.12)" : "#e2e8f0", tooltipText: dark ? "#f8fafc" : "#0f172a"
  };
}
function moneyShort(cents) { const v = (cents || 0) / 100; return v >= 1000 ? `$${(v / 1000).toFixed(1)}k` : `$${Math.round(v)}`; }
function mountCharts() {
  const Rc = window.Recharts, React = window.React, ReactDOM = window.ReactDOM;
  chartRoots = [];
  if (!Rc || !React || !ReactDOM) return;
  const h = React.createElement, t = chartTheme();
  const tooltipStyle = { backgroundColor: t.tooltipBg, border: `1px solid ${t.tooltipBorder}`, borderRadius: 8, color: t.tooltipText, fontSize: 12, boxShadow: "0 8px 24px rgba(0,0,0,.12)" };
  const legendStyle = { fontSize: 12, color: t.text };
  const renderChart = (id, node) => { const el = document.getElementById(id); if (!el) return; const root = ReactDOM.createRoot(el); chartRoots.push(root); root.render(node); };

  const outstandingEl = document.getElementById("outstanding-chart");
  if (outstandingEl) {
    const data = db.students.map(s => { const b = balance(s.id); const parts = fullName(s).split(" "); return { name: `${parts[0] || ""} ${(parts[1] || "").slice(0, 1)}`.trim(), paid: Math.round(b.paid / 100), due: Math.round(b.balance / 100), total: Math.round(b.total / 100) }; }).sort((a, b) => b.due - a.due).slice(0, 4);
    renderChart("outstanding-chart", h(Rc.ResponsiveContainer, { width: "100%", height: 235 },
      h(Rc.BarChart, { data, layout: "vertical", margin: { top: 4, right: 18, left: 10, bottom: 4 }, barCategoryGap: "30%" },
        h(Rc.CartesianGrid, { strokeDasharray: "3 3", stroke: t.grid, horizontal: false }),
        h(Rc.XAxis, { type: "number", tickFormatter: v => moneyShort(v * 100), tick: { fill: t.text, fontSize: 11 }, axisLine: false, tickLine: false }),
        h(Rc.YAxis, { type: "category", dataKey: "name", width: 82, tick: { fill: t.text, fontSize: 12 }, axisLine: false, tickLine: false }),
        h(Rc.Tooltip, { contentStyle: tooltipStyle, cursor: { fill: t.grid, opacity: 0.35 }, formatter: v => money(v * 100) }),
        h(Rc.Legend, { wrapperStyle: legendStyle, iconType: "circle", iconSize: 8 }),
        h(Rc.Bar, { dataKey: "paid", name: "Paid", stackId: "a", fill: t.blueSoft, radius: [4, 0, 0, 4], barSize: 18 }),
        h(Rc.Bar, { dataKey: "due", name: "Outstanding", stackId: "a", fill: t.blue, radius: [0, 4, 4, 0], barSize: 18 })
      )
    ));
  }
  const mixEl = document.getElementById("payment-mix-chart");
  if (mixEl) {
    const charges = db.invoices.filter(i => i.status === "ISSUED").reduce((sum, i) => sum + i.totalCents, 0);
    const posted = db.payments.filter(p => p.status === "POSTED").reduce((sum, p) => sum + p.amountCents, 0);
    const outstanding = db.students.reduce((sum, s) => sum + balance(s.id).balance, 0);
    const overdue = db.students.reduce((sum, s) => sum + balance(s.id).overdue, 0);
    const current = Math.max(0, outstanding - overdue);
    const data = [
      { name: "Collected", value: Math.round(posted / 100) },
      { name: "Current", value: Math.round(current / 100) },
      { name: "Overdue", value: Math.round(overdue / 100) }
    ].filter(d => d.value > 0);
    const colors = [t.green, t.blueSoft, t.red];
    renderChart("payment-mix-chart", h(Rc.ResponsiveContainer, { width: "100%", height: 250 },
      h(Rc.PieChart, null,
        h(Rc.Pie, { data, dataKey: "value", nameKey: "name", cx: "50%", cy: "50%", innerRadius: 62, outerRadius: 92, paddingAngle: 3, cornerRadius: 5, stroke: "none" },
          data.map((entry, index) => h(Rc.Cell, { key: entry.name, fill: colors[index % colors.length] }))),
        h(Rc.Tooltip, { contentStyle: tooltipStyle, formatter: v => money(v * 100) })
      )
    ));
    const pct = charges ? Math.round(posted / charges * 100) : 0;
    const center = document.createElement("div"); center.className = "donut-center"; center.innerHTML = `<strong>${pct}%</strong><small>collected</small>`; mixEl.appendChild(center);
  }
  const studentEl = document.getElementById("student-chart");
  if (studentEl) {
    const b = balance(viewedStudentId || session.user.studentId), data = [{ name: "Paid", value: Math.round(b.paid / 100) }, { name: "Outstanding", value: Math.round(b.balance / 100) }].filter(d => d.value > 0);
    if (!data.length) data.push({ name: "No charges", value: 1 });
    const colors = [t.green, t.amber];
    renderChart("student-chart", h(Rc.ResponsiveContainer, { width: "100%", height: 220 },
      h(Rc.PieChart, null,
        h(Rc.Pie, { data, dataKey: "value", nameKey: "name", cx: "50%", cy: "50%", innerRadius: 58, outerRadius: 86, paddingAngle: 3, cornerRadius: 5, stroke: "none" },
          data.map((entry, index) => h(Rc.Cell, { key: entry.name, fill: colors[index % colors.length] }))),
        h(Rc.Tooltip, { contentStyle: tooltipStyle, formatter: v => money(v * 100) })
      )
    ));
    const pct = b.total ? Math.round(b.paid / b.total * 100) : 0;
    const center = document.createElement("div"); center.className = "donut-center"; center.innerHTML = `<strong>${pct}%</strong><small>paid</small>`; studentEl.appendChild(center);
  }
}
function openModal(heading, body, submit, action) {
  modal.innerHTML = `<form id="modal-form"><div class="modalhead"><h2 id="modal-title">${heading}</h2></div><div class="modalbody">${body}</div><div class="modalfoot"><button type="button" class="btn" data-action="close-modal">Cancel</button><button class="btn primary" type="submit" data-action="${action}">${submit}</button></div></form>`;
  modal.setAttribute("aria-modal", "true");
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
    if (action === "menu") { const sidebarEl = document.querySelector("#sidebar"); const open = sidebarEl?.classList.toggle("open"); element.setAttribute("aria-expanded", String(Boolean(open))); return; }
    if (action === "collapse-sidebar") {
      ui.collapsed = !ui.collapsed; localStorage.setItem("student-billing:sidebar", ui.collapsed ? "1" : "0");
      document.querySelector(".shell")?.classList.toggle("sidebar-collapsed", ui.collapsed); document.querySelector("#sidebar")?.classList.toggle("collapsed", ui.collapsed);
      document.querySelectorAll('[data-action="collapse-sidebar"]').forEach(btn => { btn.setAttribute("aria-expanded", String(!ui.collapsed)); const label = ui.collapsed ? "Expand sidebar" : "Collapse sidebar"; btn.setAttribute("aria-label", label); btn.setAttribute("title", label); });
      return;
    }
    if (action === "retry-load") { bootstrap(); return; }
    if (action === "theme") { const root = document.documentElement; root.dataset.theme = root.dataset.theme === "dark" ? "light" : "dark"; localStorage.setItem("student-billing:theme", root.dataset.theme); render(); return; }
    if (action === "close-modal") { modal.close(); return; }
    if (action === "fill-login") { document.querySelector("#login-email").value = element.dataset.email; document.querySelector("#login-password").value = element.dataset.password; document.querySelectorAll(".demo-pill").forEach(c => { c.classList.remove("selected"); c.setAttribute("aria-pressed", "false"); }); element.classList.add("selected"); element.setAttribute("aria-pressed", "true"); document.querySelector("#login-password")?.focus(); showToast(`${element.dataset.label || "Demo"} credentials filled — press Sign in.`); return; }
    if (action === "logout") { await request("/auth/logout", { method: "POST" }).catch(() => {}); session.user = null; db.student = null; ui.loading = false; ui.error = ""; location.hash = "#/dashboard"; render(); return; }
    if (action === "new-entry") { if (!isStaff()) return; entryForm(); return; }
    if (action === "new-student") { if (!isStaff()) return; studentForm(); return; }
    if (action === "new-account") { if (!canAdmin()) return; modal.dataset.studentId = element.dataset.id; accountForm(element.dataset.id); modal.dataset.studentId = element.dataset.id; return; }
    if (action === "new-term") { if (!isStaff()) return; termForm(); return; }
    if (action === "view-student") { viewedStudentId = element.dataset.id; route = "/student/preview"; location.hash = `#${route}`; render(); return; }
    if (action === "back-students") { route = "/admin/students"; location.hash = `#${route}`; render(); return; }
    if (["save-entry", "save-student", "save-account", "save-term"].includes(action)) { element.disabled = true; await submitAction(action); return; }
  } catch (error) { showToast(error.message || "Could not complete this action."); const submit = modal.querySelector('button[type="submit"]'); if (submit) submit.disabled = false; }
}

window.addEventListener("hashchange", () => { route = location.hash.slice(1) || "/dashboard"; query = ""; document.querySelector("#sidebar")?.classList.remove("open"); render(); });
document.addEventListener("click", event => { const button = event.target.closest("[data-action]"); if (button) { event.preventDefault(); act(button.dataset.action, button); return; } if (event.target.closest(".nav a, .sidebottom a, .legal-card")) document.querySelector("#sidebar")?.classList.remove("open"); if (event.target === modal) modal.close(); });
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
    event.preventDefault();
    if (!event.target.reportValidity()) return;
    const fd = new FormData(event.target), button = event.target.querySelector("button[type=submit]");
    button.disabled = true; button.setAttribute("aria-busy", "true"); button.innerHTML = `${icon("clock", 16)} Signing in…`;
    try {
      const result = await request("/auth/login", { method: "POST", body: { email: fd.get("email"), password: fd.get("password") } });
      session.user = result.user; ui.error = "";
      if (!session.user.mustChangePassword) { ui.loading = true; render(); await loadData(); ui.loading = false; }
      route = "/dashboard"; location.hash = "#/dashboard"; render();
    } catch (error) { ui.loading = false; loginView(error.message); }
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
  await bootstrap();
})();
