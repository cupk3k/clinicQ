// In-memory data store. Seeded at startup by calling the crypto helpers,
// so after a fix the data is re-created with the new crypto (nothing depends on the old key).
import { encryptNote, newId } from "./crypto_utils.js";

export const patients = new Map(); // id -> { id, name, icEnc, notesEnc }
export const appointments = []; // { id, patientId, time }
export const staff = new Map([["drlee", "clinic-demo-pass"]]); // demo login only, fake data

export function addPatient({ name, ic, notes }) {
  const id = newId();
  patients.set(id, { id, name, icEnc: encryptNote(ic), notesEnc: encryptNote(notes) });
  return id;
}

export function seed() {
  patients.clear();
  appointments.length = 0;
  // Fake people, obviously-fake IC numbers.
  addPatient({ name: "Ali Test", ic: "000000-00-0001", notes: "Mild asthma. Inhaler as needed." });
  addPatient({ name: "Mei Sample", ic: "000000-00-0002", notes: "Type 2 diabetes. HbA1c review in 3 months." });
  addPatient({ name: "Raj Demo", ic: "000000-00-0003", notes: "Penicillin allergy." });
}
