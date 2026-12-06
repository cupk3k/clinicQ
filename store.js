// Data layer. Two backends with the same async functions:
//   - "mariadb" (default): the real database, over TLS (started by scripts/db.sh, settings in db/mariadb.cnf)
//   - "memory": no database, for unit tests and the drill's test runs (CLINICQ_DB=memory)
// IC numbers and medical notes are encrypted by the app BEFORE they reach the database,
// so the database only ever stores ciphertext for them.
// All people and numbers are fake. IC numbers use the 000000-00- prefix so they can't be real.
import fs from "node:fs";
import { decryptNote, encryptNote, hashStaffPassword, newId } from "./crypto_utils.js";

// ---------------------------------------------------------------------------
// Seed data
// ---------------------------------------------------------------------------
const pad = (n) => String(n).padStart(2, "0");
export function localTime(daysFromToday, hhmm) {
  const d = new Date();
  d.setDate(d.getDate() + daysFromToday);
  const [h, m] = hhmm.split(":").map(Number);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(h)}:${pad(m)}`;
}

const SEED_STAFF = [
  { id: "drlee", name: "Dr. Lee Wei Ming", role: "Doctor", password: "clinic-demo-pass" },
  { id: "nurse.aina", name: "Aina Rahman", role: "Nurse", password: "clinic-demo-pass" },
];

const SEED_PATIENTS = [
  { name: "Ali Test", ic: "000000-00-0001", phone: "012-000 0001", notes: "Mild asthma. Inhaler as needed." },
  { name: "Mei Sample", ic: "000000-00-0002", phone: "012-000 0002", notes: "Type 2 diabetes. HbA1c review in 3 months." },
  { name: "Raj Demo", ic: "000000-00-0003", phone: "012-000 0003", notes: "Penicillin allergy." },
  { name: "Siti Placeholder", ic: "000000-00-0004", phone: "012-000 0004", notes: "Antenatal check, 24 weeks. BP normal." },
  { name: "Daniel Fixture", ic: "000000-00-0005", phone: "012-000 0005", notes: "Post-op review, left knee arthroscopy." },
];

const SEED_RESULTS = [
  [
    { test: "Peak flow", value: "410", unit: "L/min", range: "400–600", flag: "normal" },
    { test: "Eosinophils", value: "0.6", unit: "×10⁹/L", range: "0.0–0.5", flag: "high" },
  ],
  [
    { test: "HbA1c", value: "7.4", unit: "%", range: "< 6.5", flag: "high" },
    { test: "Fasting glucose", value: "8.1", unit: "mmol/L", range: "3.9–5.5", flag: "high" },
    { test: "eGFR", value: "88", unit: "mL/min/1.73m²", range: "> 60", flag: "normal" },
  ],
  [
    { test: "Full blood count", value: "Normal", unit: "", range: "", flag: "normal" },
    { test: "CRP", value: "3", unit: "mg/L", range: "< 5", flag: "normal" },
  ],
];

const KEY_CHECK = "clinicq-notes-key-check";

async function seedInto(b) {
  await b.wipe();
  for (const s of SEED_STAFF) {
    await b.insertStaff({ id: s.id, name: s.name, role: s.role, passwordHash: hashStaffPassword(s.password) });
  }
  const ids = [];
  for (const p of SEED_PATIENTS) ids.push(await addPatientTo(b, p));
  for (let i = 0; i < SEED_RESULTS.length; i++) {
    for (const r of SEED_RESULTS[i]) {
      await b.insertResult({ patientId: ids[i], ...r, date: localTime(-2 - i, "08:30").slice(0, 10) });
    }
  }
  const appts = [
    [0, localTime(0, "09:00"), "Asthma review", "Dr. Lee Wei Ming"],
    [1, localTime(0, "10:30"), "Diabetes follow-up", "Dr. Lee Wei Ming"],
    [3, localTime(0, "14:00"), "Antenatal check", "Dr. Priya Nair"],
    [4, localTime(1, "11:15"), "Post-op review", "Dr. Lee Wei Ming"],
    [2, localTime(3, "16:00"), "Allergy consultation", "Dr. Lee Wei Ming"],
  ];
  for (const [i, time, reason, doctor] of appts) {
    await b.insertAppointment({ id: newId(), patientId: ids[i], time, reason, doctor });
  }
  await b.setMeta("notes_key_check", encryptNote(KEY_CHECK));
}

async function addPatientTo(b, { name, ic, notes = "", phone = "" }) {
  const id = newId();
  await b.insertPatient({
    id,
    name,
    phone,
    icEnc: encryptNote(ic),
    notesEnc: encryptNote(notes),
    createdAt: new Date().toISOString(),
  });
  return id;
}

// ---------------------------------------------------------------------------
// Memory backend
// ---------------------------------------------------------------------------
function memoryBackend() {
  const t = { staff: new Map(), patients: new Map(), appointments: [], results: [], meta: new Map() };
  return {
    kind: "memory",
    async wipe() {
      t.staff.clear(); t.patients.clear(); t.appointments.length = 0; t.results.length = 0; t.meta.clear();
    },
    async close() {},
    async getMeta(k) { return t.meta.get(k) ?? null; },
    async setMeta(k, v) { t.meta.set(k, v); },
    async countPatients() { return t.patients.size; },
    async insertStaff(s) { t.staff.set(s.id, s); },
    async getStaff(id) { return t.staff.get(id) || null; },
    async insertPatient(p) { t.patients.set(p.id, p); },
    async getPatient(id) { return t.patients.get(id) || null; },
    async listPatients() { return [...t.patients.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt)); },
    async insertAppointment(a) { t.appointments.push(a); },
    async listAppointments() { return [...t.appointments].sort((a, b) => a.time.localeCompare(b.time)); },
    async insertResult(r) { t.results.push(r); },
    async listResults(patientId) { return t.results.filter((r) => r.patientId === patientId); },
  };
}

// ---------------------------------------------------------------------------
// MariaDB backend (encrypted connection, CA-verified)
// ---------------------------------------------------------------------------
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS meta (
     k VARCHAR(64) PRIMARY KEY,
     v TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS staff (
     id VARCHAR(64) PRIMARY KEY,
     name VARCHAR(120) NOT NULL,
     role VARCHAR(40) NOT NULL,
     password_hash VARCHAR(200) NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS patients (
     id CHAR(32) PRIMARY KEY,
     name VARCHAR(120) NOT NULL,
     phone VARCHAR(40) NOT NULL DEFAULT '',
     ic_enc TEXT NOT NULL,
     notes_enc TEXT NOT NULL,
     created_at VARCHAR(30) NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS appointments (
     id CHAR(32) PRIMARY KEY,
     patient_id CHAR(32) NOT NULL,
     time VARCHAR(16) NOT NULL,
     reason VARCHAR(200) NOT NULL,
     doctor VARCHAR(120) NOT NULL,
     INDEX (time),
     FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE)`,
  `CREATE TABLE IF NOT EXISTS lab_results (
     id INT AUTO_INCREMENT PRIMARY KEY,
     patient_id CHAR(32) NOT NULL,
     test VARCHAR(120) NOT NULL,
     value VARCHAR(60) NOT NULL,
     unit VARCHAR(40) NOT NULL DEFAULT '',
     ref_range VARCHAR(60) NOT NULL DEFAULT '',
     flag VARCHAR(10) NOT NULL DEFAULT 'normal',
     date VARCHAR(10) NOT NULL,
     FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE)`,
];

async function mariadbBackend() {
  const mysql = await import("mysql2/promise");
  const caPath = process.env.CLINICQ_DB_CA || new URL("./certs/ca.crt", import.meta.url).pathname;
  const pool = mysql.createPool({
    host: process.env.CLINICQ_DB_HOST || "127.0.0.1",
    port: Number(process.env.CLINICQ_DB_PORT || 3307),
    user: process.env.CLINICQ_DB_USER || "clinicq",
    password: process.env.CLINICQ_DB_PASSWORD,
    database: process.env.CLINICQ_DB_NAME || "clinicq",
    connectionLimit: 5,
    charset: "utf8mb4",
    // Encrypted connection to the database; the server certificate must chain to our local CA.
    ssl: { ca: fs.readFileSync(caPath), rejectUnauthorized: true },
  });
  for (const sql of SCHEMA) await pool.query(sql);
  const one = async (sql, args) => (await pool.query(sql, args))[0][0] || null;
  const all = async (sql, args) => (await pool.query(sql, args))[0];
  const patientRow = (r) => r && { id: r.id, name: r.name, phone: r.phone, icEnc: r.ic_enc, notesEnc: r.notes_enc, createdAt: r.created_at };
  return {
    kind: "mariadb",
    pool,
    async wipe() {
      for (const tbl of ["lab_results", "appointments", "patients", "staff", "meta"]) await pool.query(`DELETE FROM ${tbl}`);
    },
    async close() { await pool.end(); },
    async getMeta(k) { return (await one("SELECT v FROM meta WHERE k = ?", [k]))?.v ?? null; },
    async setMeta(k, v) { await pool.query("REPLACE INTO meta (k, v) VALUES (?, ?)", [k, v]); },
    async countPatients() { return Number((await one("SELECT COUNT(*) AS n FROM patients")).n); },
    async insertStaff(s) {
      await pool.query("INSERT INTO staff (id, name, role, password_hash) VALUES (?, ?, ?, ?)", [s.id, s.name, s.role, s.passwordHash]);
    },
    async getStaff(id) {
      const r = await one("SELECT * FROM staff WHERE id = ?", [id]);
      return r && { id: r.id, name: r.name, role: r.role, passwordHash: r.password_hash };
    },
    async insertPatient(p) {
      await pool.query(
        "INSERT INTO patients (id, name, phone, ic_enc, notes_enc, created_at) VALUES (?, ?, ?, ?, ?, ?)",
        [p.id, p.name, p.phone, p.icEnc, p.notesEnc, p.createdAt],
      );
    },
    async getPatient(id) { return patientRow(await one("SELECT * FROM patients WHERE id = ?", [id])); },
    async listPatients() { return (await all("SELECT * FROM patients ORDER BY created_at")).map(patientRow); },
    async insertAppointment(a) {
      await pool.query("INSERT INTO appointments (id, patient_id, time, reason, doctor) VALUES (?, ?, ?, ?, ?)", [a.id, a.patientId, a.time, a.reason, a.doctor]);
    },
    async listAppointments() {
      return (await all("SELECT * FROM appointments ORDER BY time")).map((r) => ({
        id: r.id, patientId: r.patient_id, time: r.time, reason: r.reason, doctor: r.doctor,
      }));
    },
    async insertResult(r) {
      await pool.query(
        "INSERT INTO lab_results (patient_id, test, value, unit, ref_range, flag, date) VALUES (?, ?, ?, ?, ?, ?, ?)",
        [r.patientId, r.test, r.value, r.unit, r.range, r.flag, r.date],
      );
    },
    async listResults(patientId) {
      return (await all("SELECT * FROM lab_results WHERE patient_id = ? ORDER BY id", [patientId])).map((r) => ({
        test: r.test, value: r.value, unit: r.unit, range: r.ref_range, flag: r.flag, date: r.date,
      }));
    },
  };
}

// ---------------------------------------------------------------------------
// Public API used by app.js
// ---------------------------------------------------------------------------
let b = null;

export async function initStore({ reset = false } = {}) {
  if (b) return b.kind;
  b = (process.env.CLINICQ_DB || "mariadb") === "memory" ? memoryBackend() : await mariadbBackend();
  if (reset || (await b.countPatients()) === 0) {
    await seedInto(b);
  } else {
    // If the notes key changed (e.g. after the hardcoded-key fix rotates it), old rows can't be decrypted.
    // The data is fake, so re-seed with a clear warning instead of failing on every page.
    try {
      if (decryptNote(await b.getMeta("notes_key_check")) !== KEY_CHECK) throw new Error("mismatch");
    } catch {
      console.warn("WARNING: the database was encrypted with a different notes key. Re-seeding the demo data.");
      await seedInto(b);
    }
  }
  return b.kind;
}

export async function closeStore() {
  if (b) await b.close();
  b = null;
}

export const storeKind = () => b?.kind;
export const getStaff = (id) => b.getStaff(id);
export const getPatient = (id) => b.getPatient(id);
export const listPatients = () => b.listPatients();
export const addPatient = (p) => addPatientTo(b, p);
export const listAppointments = () => b.listAppointments();
export const resultsFor = (patientId) => b.listResults(patientId);

export async function addAppointment({ patientId, time, reason = "Consultation", doctor = "Dr. Lee Wei Ming" }) {
  const appt = { id: newId(), patientId, time, reason, doctor };
  await b.insertAppointment(appt);
  return appt;
}
