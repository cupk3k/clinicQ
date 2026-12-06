// ClinicQ front end: plain JavaScript, hash routing, talks to the JSON API with the encrypted session cookie.
const $app = document.getElementById("app");
const $toast = document.getElementById("toast");
let me = null;

// ---------- helpers ----------
const esc = (v) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

async function api(path, { method = "GET", body } = {}) {
  const res = await fetch(path, {
    method,
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
    credentials: "same-origin",
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== "/staff/login") {
    // /staff/me is the "am I signed in?" check on page load: no warning for a first visit.
    const wasSignedIn = me !== null;
    me = null;
    renderLogin(wasSignedIn ? "Your session has ended. Please sign in again." : "");
    throw new Error("unauthorised");
  }
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

function toast(msg) {
  $toast.textContent = msg;
  $toast.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => ($toast.hidden = true), 2600);
}

const pad = (n) => String(n).padStart(2, "0");
const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const fmtTime = (t) => t.slice(11, 16);
function fmtDay(t) {
  const day = t.slice(0, 10);
  if (day === todayStr()) return "Today";
  const d = new Date(`${day}T00:00`);
  const tmr = new Date();
  tmr.setDate(tmr.getDate() + 1);
  if (day === `${tmr.getFullYear()}-${pad(tmr.getMonth() + 1)}-${pad(tmr.getDate())}`) return "Tomorrow";
  return d.toLocaleDateString("en-MY", { weekday: "short", day: "numeric", month: "short" });
}
const maskIc = (ic) => ic.replace(/^\d{6}-\d{2}-\d{2}/, "••••••-••-••");
const initials = (name) => name.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();

const icons = {
  home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/></svg>',
  users: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7"/><path d="M18 14.5a6.5 6.5 0 0 1 3.5 5.5"/></svg>',
  cal: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4.5" width="18" height="16" rx="2"/><path d="M3 9.5h18M8 2.5v4M16 2.5v4"/></svg>',
  flask: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 3h6M10 3v6.5L4.5 19a1.3 1.3 0 0 0 1.1 2h12.8a1.3 1.3 0 0 0 1.1-2L14 9.5V3"/><path d="M7.5 15h9"/></svg>',
  lock: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="10.5" width="16" height="10" rx="2"/><path d="M8 10.5V7a4 4 0 0 1 8 0v3.5"/></svg>',
  cross: '<svg viewBox="0 0 32 32" width="18" height="18"><path d="M13 7h6v6h6v6h-6v6h-6v-6H7v-6h6z" fill="white"/></svg>',
};

// ---------- shell ----------
function shell(active, inner) {
  const link = (href, key, icon, label) =>
    `<a href="${href}" ${active === key ? 'aria-current="page"' : ""}>${icons[icon]}${label}</a>`;
  $app.innerHTML = `
    <div class="shell">
      <aside class="sidebar">
        <div class="brand"><span class="brand-mark">${icons.cross}</span>ClinicQ</div>
        <nav class="nav" aria-label="Main">
          ${link("#/", "home", "home", "Dashboard")}
          ${link("#/patients", "patients", "users", "Patients")}
          ${link("#/appointments", "appointments", "cal", "Appointments")}
          ${link("#/lab", "lab", "flask", "Lab results")}
        </nav>
        <div class="sidebar-foot">
          <div class="who small"><strong>${esc(me.name)}</strong><span class="muted">${esc(me.role)}</span></div>
          <button class="link small" id="logout" style="justify-self:start">Sign out</button>
        </div>
      </aside>
      <main class="main" id="main">${inner}</main>
    </div>
    <div class="conn" id="conn"></div>`;
  document.getElementById("logout").onclick = async () => {
    await api("/staff/logout", { method: "POST" }).catch(() => {});
    me = null;
    location.hash = "#/";
    renderLogin();
  };
  showConnection();
}

async function showConnection() {
  const el = document.getElementById("conn");
  if (!el) return;
  const c = await api("/connection").catch(() => null);
  if (!c) return;
  el.innerHTML = c.encrypted
    ? `<span class="badge ok" title="${esc(c.cipher)}">${icons.lock} Encrypted · ${esc(c.protocol)}</span>`
    : `<span class="badge danger">Not encrypted (HTTP)</span>`;
}

const loading = '<div class="empty">Loading…</div>';

// ---------- login ----------
function renderLogin(message = "") {
  $app.innerHTML = `
    <div class="login-wrap">
      <div class="card card-pad login">
        <div class="brand"><span class="brand-mark">${icons.cross}</span>ClinicQ</div>
        <p class="muted" style="margin:0 0 18px">Staff sign-in</p>
        <form class="form" id="login-form" novalidate>
          <label>Username <input name="user" autocomplete="username" required autofocus></label>
          <label>Password <input name="password" type="password" autocomplete="current-password" required></label>
          <p class="error" id="login-error">${esc(message)}</p>
          <button class="primary" type="submit">Sign in</button>
        </form>
        <p class="hint" style="margin:16px 0 0">Demo accounts: <span class="mono">drlee</span> or <span class="mono">nurse.aina</span>, password <span class="mono">clinic-demo-pass</span>. All patient data is fake.</p>
      </div>
    </div>`;
  const form = document.getElementById("login-form");
  form.onsubmit = async (e) => {
    e.preventDefault();
    const btn = form.querySelector("button");
    btn.disabled = true;
    try {
      const { user } = await api("/staff/login", { method: "POST", body: Object.fromEntries(new FormData(form)) });
      me = user;
      route();
    } catch (err) {
      document.getElementById("login-error").textContent = err.message;
    } finally {
      btn.disabled = false;
    }
  };
}

// ---------- dashboard ----------
async function renderDashboard() {
  const hour = new Date().getHours();
  const greet = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  shell("home", `
    <div class="page-head">
      <div><h1>${greet}, ${esc(me.name.split(" ").slice(0, 2).join(" "))}</h1>
      <p class="muted">${new Date().toLocaleDateString("en-MY", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</p></div>
      <a class="btn" href="#/patients?new=1">+ New patient</a>
    </div>
    <div id="dash">${loading}</div>`);
  const [patients, appts] = await Promise.all([api("/patients"), api("/appointments")]);
  const today = appts.filter((a) => a.time.startsWith(todayStr()));
  const upcoming = appts.filter((a) => a.time.slice(0, 10) > todayStr()).slice(0, 4);
  const row = (a) => `
    <li><span class="time">${fmtTime(a.time)}</span>
      <div style="flex:1"><a href="#/patients/${esc(a.patientId)}"><strong>${esc(a.patientName)}</strong></a>
      <div class="small muted">${esc(a.reason)} · ${esc(a.doctor)}</div></div>
      ${a.time.startsWith(todayStr()) ? "" : `<span class="badge">${esc(fmtDay(a.time))}</span>`}
    </li>`;
  document.getElementById("dash").innerHTML = `
    <div class="grid grid-3" style="margin-bottom:16px">
      <div class="card card-pad stat"><div class="label">Patients</div><div class="value">${patients.length}</div></div>
      <div class="card card-pad stat"><div class="label">Appointments today</div><div class="value">${today.length}</div></div>
      <div class="card card-pad stat"><div class="label">Upcoming this week</div><div class="value">${appts.length - today.length}</div></div>
    </div>
    <div class="grid grid-2">
      <section class="card">
        <div class="card-head"><h2>Today's schedule</h2><a class="small" href="#/appointments">All appointments</a></div>
        ${today.length ? `<ul class="list">${today.map(row).join("")}</ul>` : '<div class="empty">No appointments today.</div>'}
      </section>
      <section class="card">
        <div class="card-head"><h2>Coming up</h2></div>
        ${upcoming.length ? `<ul class="list">${upcoming.map(row).join("")}</ul>` : '<div class="empty">Nothing booked.</div>'}
      </section>
    </div>`;
}

// ---------- patients ----------
async function renderPatients(params) {
  shell("patients", `
    <div class="page-head">
      <div><h1>Patients</h1><p class="muted">IC numbers and medical notes are stored encrypted.</p></div>
      <div style="display:flex;gap:10px"><input class="search" id="q" type="search" placeholder="Search by name" aria-label="Search patients">
      <button class="primary" id="add">+ New patient</button></div>
    </div>
    <section class="card" id="list">${loading}</section>
    ${patientDialog()}`);
  const patients = await api("/patients");
  const draw = (q = "") => {
    const rows = patients.filter((p) => p.name.toLowerCase().includes(q.toLowerCase()));
    document.getElementById("list").innerHTML = rows.length
      ? `<table><thead><tr><th>Name</th><th>IC number</th><th>Phone</th><th>Next appointment</th></tr></thead><tbody>
        ${rows.map((p) => `
          <tr class="clickable" data-id="${esc(p.id)}" tabindex="0">
            <td><strong>${esc(p.name)}</strong></td><td class="mono">${esc(p.icMasked)}</td><td>${esc(p.phone || "—")}</td>
            <td>${p.nextAppointment ? `${esc(fmtDay(p.nextAppointment))}, ${fmtTime(p.nextAppointment)}` : '<span class="muted">—</span>'}</td>
          </tr>`).join("")}</tbody></table>`
      : '<div class="empty">No patients match.</div>';
    document.querySelectorAll("tr[data-id]").forEach((tr) => {
      const go = () => (location.hash = `#/patients/${tr.dataset.id}`);
      tr.onclick = go;
      tr.onkeydown = (e) => e.key === "Enter" && go();
    });
  };
  draw();
  document.getElementById("q").oninput = (e) => draw(e.target.value);
  wirePatientDialog();
  document.getElementById("add").onclick = () => document.getElementById("patient-dialog").showModal();
  if (params.get("new")) document.getElementById("patient-dialog").showModal();
}

function patientDialog() {
  return `
    <dialog id="patient-dialog" aria-labelledby="pd-title">
      <div class="card-head"><h2 id="pd-title">New patient</h2></div>
      <form class="form" id="patient-form" novalidate>
        <label>Full name <input name="name" required></label>
        <div class="form-row">
          <label>IC number <input name="ic" placeholder="000000-00-0000" required></label>
          <label>Phone <input name="phone" placeholder="012-000 0000"></label>
        </div>
        <label>Medical notes <textarea name="notes" placeholder="Stored encrypted"></textarea></label>
        <p class="error" id="pd-error"></p>
        <div class="actions"><button type="button" id="pd-cancel">Cancel</button><button class="primary" type="submit">Save patient</button></div>
      </form>
    </dialog>`;
}

function wirePatientDialog() {
  const dlg = document.getElementById("patient-dialog");
  const form = document.getElementById("patient-form");
  document.getElementById("pd-cancel").onclick = () => dlg.close();
  form.onsubmit = async (e) => {
    e.preventDefault();
    try {
      const { id } = await api("/patients", { method: "POST", body: Object.fromEntries(new FormData(form)) });
      dlg.close();
      toast("Patient saved");
      location.hash = `#/patients/${id}`;
    } catch (err) {
      document.getElementById("pd-error").textContent = err.message;
    }
  };
}

async function renderPatient(id) {
  shell("patients", `<a class="back" href="#/patients">← All patients</a><div id="pt">${loading}</div>`);
  const p = await api(`/patients/${encodeURIComponent(id)}`);
  document.getElementById("pt").innerHTML = `
    <div class="page-head">
      <div style="display:flex;align-items:center;gap:14px">
        <span class="brand-mark" style="width:44px;height:44px;border-radius:50%;color:white;font-weight:700">${esc(initials(p.name))}</span>
        <div><h1>${esc(p.name)}</h1><p class="muted">Patient since ${new Date(p.createdAt).toLocaleDateString("en-MY")}</p></div>
      </div>
    </div>
    <div class="grid grid-2">
      <div class="grid">
        <section class="card card-pad">
          <h2 style="margin-bottom:14px">Details</h2>
          <dl class="kv">
            <dt>IC number</dt><dd><span class="mono" id="ic">${esc(maskIc(p.ic))}</span>
              <button class="link small" id="reveal" style="margin-left:8px">Show</button></dd>
            <dt>Phone</dt><dd>${esc(p.phone || "—")}</dd>
          </dl>
          <h2 style="margin:20px 0 10px">Medical notes <span class="badge brand">${icons.lock} Encrypted at rest</span></h2>
          <p class="notes">${esc(p.notes || "No notes.")}</p>
        </section>
        <section class="card">
          <div class="card-head"><h2>Lab results</h2><button id="fetch-lab">Fetch from partner lab</button></div>
          <div id="lab-out"><div class="empty">Results are fetched over the encrypted lab channel.</div></div>
        </section>
      </div>
      <section class="card">
        <div class="card-head"><h2>Appointments</h2></div>
        ${p.appointments.length
          ? `<ul class="list">${p.appointments.map((a) => `
              <li><div style="flex:1"><strong>${esc(fmtDay(a.time))}, ${fmtTime(a.time)}</strong>
              <div class="small muted">${esc(a.reason)} · ${esc(a.doctor)}</div></div></li>`).join("")}</ul>`
          : '<div class="empty">No appointments yet.</div>'}
        <form class="form card-pad" id="book" style="border-top:1px solid var(--line)">
          <h2>Book appointment</h2>
          <label>Date and time <input name="time" type="datetime-local" required></label>
          <label>Reason <input name="reason" placeholder="Consultation"></label>
          <p class="error" id="book-error"></p>
          <button class="primary" type="submit">Book</button>
        </form>
      </section>
    </div>`;
  let shown = false;
  document.getElementById("reveal").onclick = (e) => {
    shown = !shown;
    document.getElementById("ic").textContent = shown ? p.ic : maskIc(p.ic);
    e.target.textContent = shown ? "Hide" : "Show";
  };
  document.getElementById("fetch-lab").onclick = (e) => fetchLab(p.id, e.target);
  document.getElementById("book").onsubmit = async (e) => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.target));
    try {
      await api("/appointments", { method: "POST", body: { patientId: p.id, ...body } });
      toast("Appointment booked");
      renderPatient(p.id);
    } catch (err) {
      document.getElementById("book-error").textContent = err.message;
    }
  };
}

async function fetchLab(patientId, btn, target = "lab-out") {
  btn.disabled = true;
  try {
    const r = await api(`/lab/results/${encodeURIComponent(patientId)}`, { method: "POST" });
    const flag = (f) => (f === "high" ? '<span class="badge warn">High</span>' : f === "low" ? '<span class="badge warn">Low</span>' : '<span class="badge ok">Normal</span>');
    document.getElementById(target).innerHTML = `
      <table><thead><tr><th>Test</th><th>Result</th><th>Reference</th><th></th></tr></thead><tbody>
      ${r.results.map((x) => `<tr><td>${esc(x.test)}<div class="small muted">${esc(x.date)}</div></td>
        <td><strong>${esc(x.value)}</strong> <span class="small muted">${esc(x.unit)}</span></td>
        <td class="small muted">${esc(x.range || "—")}</td><td>${flag(x.flag)}</td></tr>`).join("")}
      </tbody></table>
      <div class="card-pad"><div class="secure-box">
        <strong>${icons.lock} Received over the encrypted lab channel</strong>
        <span>New shared key for this transfer · fingerprint <span class="mono">${esc(r.fingerprint)}</span></span>
        <span>${r.encryptedBytes} encrypted bytes (AES-256-GCM): <span class="mono">${esc(r.encryptedPreview)}</span></span>
      </div></div>`;
  } catch (err) {
    if (err.message !== "unauthorised") toast(err.message);
  } finally {
    btn.disabled = false;
  }
}

// ---------- appointments ----------
async function renderAppointments() {
  shell("appointments", `
    <div class="page-head"><div><h1>Appointments</h1><p class="muted">All upcoming bookings.</p></div></div>
    <div class="grid grid-2"><section class="card" id="appts">${loading}</section>
    <section class="card"><div class="card-head"><h2>Book appointment</h2></div>
      <form class="form card-pad" id="book-any"><label>Patient <select name="patientId" id="pick" required></select></label>
      <label>Date and time <input name="time" type="datetime-local" required></label>
      <div class="form-row"><label>Reason <input name="reason" placeholder="Consultation"></label>
      <label>Doctor <select name="doctor"><option>Dr. Lee Wei Ming</option><option>Dr. Priya Nair</option></select></label></div>
      <p class="error" id="ba-error"></p><button class="primary" type="submit">Book</button></form></section></div>`);
  const [appts, patients] = await Promise.all([api("/appointments"), api("/patients")]);
  document.getElementById("pick").innerHTML = patients.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join("");
  const groups = {};
  appts.filter((a) => a.time.slice(0, 10) >= todayStr()).forEach((a) => (groups[a.time.slice(0, 10)] ??= []).push(a));
  const days = Object.keys(groups).sort();
  document.getElementById("appts").innerHTML = days.length
    ? days.map((d) => `
        <div class="card-head"><h2>${esc(fmtDay(`${d}T00:00`))}</h2><span class="small muted">${groups[d].length} booked</span></div>
        <ul class="list">${groups[d].map((a) => `
          <li><span class="time">${fmtTime(a.time)}</span><div style="flex:1">
          <a href="#/patients/${esc(a.patientId)}"><strong>${esc(a.patientName)}</strong></a>
          <div class="small muted">${esc(a.reason)} · ${esc(a.doctor)}</div></div></li>`).join("")}</ul>`).join("")
    : '<div class="empty">No upcoming appointments.</div>';
  document.getElementById("book-any").onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api("/appointments", { method: "POST", body: Object.fromEntries(new FormData(e.target)) });
      toast("Appointment booked");
      renderAppointments();
    } catch (err) {
      document.getElementById("ba-error").textContent = err.message;
    }
  };
}

// ---------- lab ----------
async function renderLab() {
  shell("lab", `
    <div class="page-head"><div><h1>Lab results</h1>
      <p class="muted">Results come from our partner lab. Each transfer agrees a new shared key, then the results travel encrypted.</p></div></div>
    <div class="grid grid-2">
      <section class="card"><div class="card-head"><h2>Fetch results</h2></div>
        <div class="card-pad form"><label>Patient <select id="lab-pick"></select></label>
        <button class="primary" id="lab-go" style="justify-self:start">Fetch from partner lab</button></div>
        <div id="lab-results"></div></section>
      <section class="card card-pad"><h2 style="margin-bottom:10px">Lab channel</h2>
        <p class="muted small" style="margin-top:0">Test the key exchange with the partner lab. Only a fingerprint of the key is shown, never the key.</p>
        <button id="hs">Test connection</button><div id="hs-out" style="margin-top:12px"></div></section>
    </div>`);
  const patients = await api("/patients");
  document.getElementById("lab-pick").innerHTML = patients.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join("");
  document.getElementById("lab-go").onclick = (e) => fetchLab(document.getElementById("lab-pick").value, e.target, "lab-results");
  document.getElementById("hs").onclick = async (e) => {
    e.target.disabled = true;
    try {
      const r = await api("/lab/handshake", { method: "POST" });
      document.getElementById("hs-out").innerHTML =
        `<div class="secure-box"><strong>${icons.lock} Shared key agreed</strong><span>Fingerprint <span class="mono">${esc(r.fingerprint)}</span></span></div>`;
    } catch (err) {
      if (err.message !== "unauthorised") toast(err.message);
    } finally {
      e.target.disabled = false;
    }
  };
}

// ---------- router ----------
async function route() {
  if (!me) {
    me = await api("/staff/me").catch(() => null);
    if (!me) return;
  }
  const [path, query = ""] = location.hash.replace(/^#/, "").split("?");
  const params = new URLSearchParams(query);
  const parts = (path || "/").split("/").filter(Boolean);
  try {
    if (parts[0] === "patients" && parts[1]) await renderPatient(parts[1]);
    else if (parts[0] === "patients") await renderPatients(params);
    else if (parts[0] === "appointments") await renderAppointments();
    else if (parts[0] === "lab") await renderLab();
    else await renderDashboard();
  } catch (err) {
    if (err.message !== "unauthorised") {
      const main = document.getElementById("main");
      if (main) main.innerHTML = `<div class="card empty">Something went wrong: ${esc(err.message)}</div>`;
    }
  }
}

window.addEventListener("hashchange", route);
route();
