// ClinicQ: ALL crypto lives in this file.
//
// WARNING: this is a deliberately vulnerable sample app for the Crypto Fire Drill demo.
// The weak crypto below is planted ON PURPOSE so the scanner can find it and the drill can fix it.
//
// Rules (so auto-fix templates work):
//   - Each planted flaw sits in its own function, written on one clear line.
//   - A fix replaces a whole function and keeps its name, inputs and return type.
//   - Routes never call node:crypto directly; they call these helpers.

import crypto from "node:crypto";
import jwt from "jsonwebtoken";

// ---------------------------------------------------------------------------
// Patient notes encryption (AES-256-GCM)
// PLANTED FLAW (hardcoded-aes-key, red): the encryption key is written in the code.
// Fix: read it from process.env.CLINICQ_NOTES_KEY and add it to .env.example.
// ---------------------------------------------------------------------------
const NOTES_KEY = "9f2c4e7a1b3d5f6081a2c4e6f8091b2d3c4e5f60718293a4b5c6d7e8f9012345";

function notesKey() {
  if (!NOTES_KEY) {
    throw new Error("CLINICQ_NOTES_KEY is not set (expected 64 hex characters)");
  }
  const key = Buffer.from(NOTES_KEY, "hex");
  if (key.length !== 32) {
    throw new Error("CLINICQ_NOTES_KEY must be 64 hex characters (32 bytes)");
  }
  return key;
}

// Good practice (green): AES-256-GCM with a fresh random 12-byte IV per message.
export function encryptNote(text) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", notesKey(), iv, { authTagLength: 16 });
  const ciphertext = Buffer.concat([cipher.update(String(text), "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv, tag, ciphertext].map((b) => b.toString("base64")).join(".");
}

export function decryptNote(blob) {
  const [iv, tag, ciphertext] = String(blob).split(".").map((s) => Buffer.from(s, "base64"));
  const decipher = crypto.createDecipheriv("aes-256-gcm", notesKey(), iv, { authTagLength: 16 });
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}

// ---------------------------------------------------------------------------
// Partner lab key exchange
// PLANTED FLAW (ecdh-key-exchange, red): classic ECDH on P-256, not quantum-safe.
// Fix (review): hybrid X25519 + ML-KEM-768 -> HKDF-SHA256, same name and return value.
//
// Simulates BOTH sides (clinic and lab) in one call, so the test can check they agree.
// Returns { clinicKey: Buffer(32), labKey: Buffer(32) }.
// ---------------------------------------------------------------------------
export function deriveSharedKey() {
  const clinic = crypto.createECDH("prime256v1");
  const lab = crypto.createECDH("prime256v1");
  const clinicPublic = clinic.generateKeys();
  const labPublic = lab.generateKeys();

  const clinicSecret = clinic.computeSecret(labPublic);
  const labSecret = lab.computeSecret(clinicPublic);

  const info = Buffer.from("clinicq-lab-channel-v1");
  const clinicKey = Buffer.from(crypto.hkdfSync("sha256", clinicSecret, Buffer.alloc(0), info, 32));
  const labKey = Buffer.from(crypto.hkdfSync("sha256", labSecret, Buffer.alloc(0), info, 32));
  return { clinicKey, labKey };
}

// ---------------------------------------------------------------------------
// Staff login tokens
// PLANTED FLAW (jwt-es256, orange): JWT signed with ECDSA P-256 (ES256).
// No template: the post-quantum fix is ML-DSA, but JWT libraries don't support it yet -> needs a human.
// ---------------------------------------------------------------------------
const staffSigningKeys = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" });

export function signStaffToken(user) {
  return jwt.sign({ user }, staffSigningKeys.privateKey, { algorithm: "ES256", expiresIn: "1h" });
}

export function verifyStaffToken(token) {
  return jwt.verify(token, staffSigningKeys.publicKey, { algorithms: ["ES256"] });
}

// ---------------------------------------------------------------------------
// Good practice (green): random IDs and SHA-256 checksums.
// ---------------------------------------------------------------------------
export function newId() {
  return crypto.randomBytes(16).toString("hex");
}

export function fileChecksum(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}
