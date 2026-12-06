// ClinicQ routes. No crypto here: everything goes through crypto_utils.js.
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import {
  decryptNote,
  decryptWithKey,
  deriveSharedKey,
  encryptWithKey,
  fileChecksum,
  openSessionCookie,
  sealSessionCookie,
  signStaffToken,
  verifyStaffPassword,
  verifyStaffToken,
} from "./crypto_utils.js";
import {
  addAppointment,
  addPatient,
  getPatient,
  getStaff,
  initStore,
  listAppointments,
  listPatients,
  resultsFor,
  storeKind,
} from "./store.js";

const COOKIE = "cq_session";
const PUBLIC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "public");

function readCookie(req, name) {
  for (const part of (req.get("cookie") || "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return null;
}

const maskIc = (ic) => ic.replace(/^\d{6}-\d{2}-\d{2}/, "••••••-••-••");
const nowLocal = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
// Express 4 doesn't catch errors from async handlers on its own.
const h = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export async function createApp() {
  await initStore();
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json());
  app.use(express.static(PUBLIC_DIR));

  // Staff auth: encrypted session cookie (browser) or Bearer token (API clients and tests).
  function requireStaff(req, res, next) {
    try {
      const bearer = (req.get("authorization") || "").replace(/^Bearer /, "");
      const cookie = readCookie(req, COOKIE);
      const token = bearer || (cookie ? openSessionCookie(cookie) : "");
      const claims = verifyStaffToken(token);
      req.staff = { id: claims.user, name: claims.name, role: claims.role };
      next();
    } catch {
      res.status(401).json({ error: "staff login required" });
    }
  }

  function sessionCookie(req, value, maxAge) {
    const secure = req.secure ? "; Secure" : "";
    return `${COOKIE}=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${secure}`;
  }

  app.get("/health", (req, res) => res.json({ ok: true, app: "clinicq", db: storeKind() }));

  // What protects this connection (shown in the UI footer).
  app.get("/connection", (req, res) => {
    const s = req.socket;
    res.json({
      encrypted: Boolean(s.encrypted),
      protocol: s.encrypted ? s.getProtocol() : null,
      cipher: s.encrypted ? s.getCipher()?.name : null,
      db: storeKind(),
    });
  });

  app.post("/staff/login", h(async (req, res) => {
    const { user, password } = req.body || {};
    const account = user ? await getStaff(String(user)) : null;
    if (!account || !verifyStaffPassword(password, account.passwordHash)) {
      return res.status(401).json({ error: "Wrong username or password" });
    }
    const token = signStaffToken(account.id, { name: account.name, role: account.role });
    res.set("Set-Cookie", sessionCookie(req, sealSessionCookie(token), 3600));
    res.json({ token, user: { id: account.id, name: account.name, role: account.role } });
  }));

  app.post("/staff/logout", (req, res) => {
    res.set("Set-Cookie", sessionCookie(req, "", 0));
    res.json({ ok: true });
  });

  app.get("/staff/me", requireStaff, (req, res) => res.json(req.staff));

  app.get("/patients", requireStaff, h(async (req, res) => {
    const [patients, appts] = await Promise.all([listPatients(), listAppointments()]);
    const now = nowLocal();
    res.json(
      patients.map((p) => ({
        id: p.id,
        name: p.name,
        phone: p.phone,
        icMasked: maskIc(decryptNote(p.icEnc)),
        nextAppointment: appts.find((a) => a.patientId === p.id && a.time >= now)?.time || null,
      })),
    );
  }));

  app.post("/patients", requireStaff, h(async (req, res) => {
    const { name, ic, notes, phone } = req.body || {};
    if (!name || !ic) return res.status(400).json({ error: "Name and IC number are required" });
    if (!/^\d{6}-\d{2}-\d{4}$/.test(ic)) return res.status(400).json({ error: "IC number must look like 000000-00-0000" });
    res.status(201).json({ id: await addPatient({ name, ic, notes: notes || "", phone: phone || "" }) });
  }));

  app.get("/patients/:id", requireStaff, h(async (req, res) => {
    const p = await getPatient(req.params.id);
    if (!p) return res.status(404).json({ error: "not found" });
    const appts = (await listAppointments()).filter((a) => a.patientId === p.id);
    res.json({
      id: p.id,
      name: p.name,
      phone: p.phone,
      ic: decryptNote(p.icEnc),
      notes: decryptNote(p.notesEnc),
      createdAt: p.createdAt,
      appointments: appts,
    });
  }));

  app.post("/appointments", requireStaff, h(async (req, res) => {
    const { patientId, time, reason, doctor } = req.body || {};
    if (!patientId || !time || !(await getPatient(patientId))) {
      return res.status(400).json({ error: "Patient and time are required" });
    }
    res.status(201).json(await addAppointment({ patientId, time, reason: reason || undefined, doctor: doctor || undefined }));
  }));

  app.get("/appointments", requireStaff, h(async (req, res) => {
    const [appts, patients] = await Promise.all([listAppointments(), listPatients()]);
    const names = new Map(patients.map((p) => [p.id, p.name]));
    res.json(appts.map((a) => ({ ...a, patientName: names.get(a.patientId) || "Unknown" })));
  }));

  // Sets up a shared key with the partner lab. Returns a fingerprint only, never the key.
  app.post("/lab/handshake", requireStaff, (req, res) => {
    const { clinicKey, labKey } = deriveSharedKey();
    if (!clinicKey.equals(labKey)) return res.status(500).json({ error: "key agreement failed" });
    res.json({ ok: true, fingerprint: fileChecksum(clinicKey).slice(0, 16) });
  });

  // Fetch a patient's lab results from the partner lab over the encrypted lab channel:
  // new key exchange -> the lab encrypts the results with its key -> the clinic decrypts with its key.
  app.post("/lab/results/:patientId", requireStaff, h(async (req, res) => {
    const p = await getPatient(req.params.patientId);
    if (!p) return res.status(404).json({ error: "not found" });
    const { clinicKey, labKey } = deriveSharedKey();
    const sealed = encryptWithKey(labKey, JSON.stringify(await resultsFor(p.id))); // what travels between lab and clinic
    const results = JSON.parse(decryptWithKey(clinicKey, sealed));
    res.json({
      fingerprint: fileChecksum(clinicKey).slice(0, 16),
      encryptedBytes: Buffer.byteLength(sealed),
      encryptedPreview: `${sealed.slice(0, 48)}…`,
      results,
    });
  }));

  // Anything else that isn't an API route gets the single-page UI.
  app.get(/^\/(?!api\/).*/, (req, res, next) => {
    if (req.accepts("html")) return res.sendFile(path.join(PUBLIC_DIR, "index.html"));
    next();
  });

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    console.error(err);
    res.status(500).json({ error: "Something went wrong on the server" });
  });

  return app;
}
