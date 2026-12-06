// ClinicQ routes. No crypto here: everything goes through crypto_utils.js.
import express from "express";
import {
  decryptNote,
  deriveSharedKey,
  fileChecksum,
  newId,
  signStaffToken,
  verifyStaffToken,
} from "./crypto_utils.js";
import { addPatient, appointments, patients, seed, staff } from "./store.js";

export function createApp() {
  seed();
  const app = express();
  app.use(express.json());

  function requireStaff(req, res, next) {
    const token = (req.get("authorization") || "").replace(/^Bearer /, "");
    try {
      req.staff = verifyStaffToken(token).user;
      next();
    } catch {
      res.status(401).json({ error: "staff token required" });
    }
  }

  app.get("/health", (req, res) => res.json({ ok: true, app: "clinicq" }));

  app.post("/staff/login", (req, res) => {
    const { user, password } = req.body || {};
    if (!user || staff.get(user) !== password) return res.status(401).json({ error: "bad login" });
    res.json({ token: signStaffToken(user) });
  });

  app.post("/patients", requireStaff, (req, res) => {
    const { name, ic, notes } = req.body || {};
    if (!name || !ic) return res.status(400).json({ error: "name and ic are required" });
    res.status(201).json({ id: addPatient({ name, ic, notes: notes || "" }) });
  });

  app.get("/patients", requireStaff, (req, res) => {
    res.json([...patients.values()].map(({ id, name }) => ({ id, name })));
  });

  app.get("/patients/:id", requireStaff, (req, res) => {
    const p = patients.get(req.params.id);
    if (!p) return res.status(404).json({ error: "not found" });
    res.json({ id: p.id, name: p.name, ic: decryptNote(p.icEnc), notes: decryptNote(p.notesEnc) });
  });

  app.post("/appointments", (req, res) => {
    const { patientId, time } = req.body || {};
    if (!patients.has(patientId) || !time) return res.status(400).json({ error: "patientId and time are required" });
    const appt = { id: newId(), patientId, time };
    appointments.push(appt);
    res.status(201).json(appt);
  });

  app.get("/appointments", (req, res) => res.json(appointments));

  // Sets up a shared key with the partner lab. Returns a fingerprint only, never the key.
  app.post("/lab/handshake", requireStaff, (req, res) => {
    const { clinicKey, labKey } = deriveSharedKey();
    if (!clinicKey.equals(labKey)) return res.status(500).json({ error: "key agreement failed" });
    res.json({ ok: true, fingerprint: fileChecksum(clinicKey).slice(0, 16) });
  });

  return app;
}
