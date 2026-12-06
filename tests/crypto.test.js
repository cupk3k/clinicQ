import { test } from "node:test";
import assert from "node:assert/strict";
import {
  decryptNote,
  deriveSharedKey,
  encryptNote,
  fileChecksum,
  newId,
  signStaffToken,
  verifyStaffToken,
} from "../crypto_utils.js";

test("notes decrypt back to the original text", () => {
  const note = "IC 000000-00-0009, chest pain, refer to cardiology";
  assert.equal(decryptNote(encryptNote(note)), note);
});

test("encrypting the same note twice gives different blobs (random IV)", () => {
  assert.notEqual(encryptNote("same"), encryptNote("same"));
});

test("a tampered blob fails to decrypt", () => {
  const [iv, tag, ct] = encryptNote("secret").split(".");
  const flipped = Buffer.from(ct, "base64");
  flipped[0] ^= 1;
  assert.throws(() => decryptNote([iv, tag, flipped.toString("base64")].join(".")));
});

test("clinic and lab derive the same 32-byte key", () => {
  const { clinicKey, labKey } = deriveSharedKey();
  assert.equal(clinicKey.length, 32);
  assert.ok(clinicKey.equals(labKey));
});

test("each handshake gives a fresh key", () => {
  assert.ok(!deriveSharedKey().clinicKey.equals(deriveSharedKey().clinicKey));
});

test("staff token round-trips", () => {
  assert.equal(verifyStaffToken(signStaffToken("drlee")).user, "drlee");
});

test("ids are random hex and checksums are stable", () => {
  assert.match(newId(), /^[0-9a-f]{32}$/);
  assert.equal(fileChecksum(Buffer.from("x")), fileChecksum(Buffer.from("x")));
});

import {
  decryptWithKey,
  encryptWithKey,
  openSessionCookie,
  sealSessionCookie,
  tlsServerOptions,
} from "../crypto_utils.js";

test("session cookie seals and opens", () => {
  const sealed = sealSessionCookie("header.payload.signature");
  assert.notEqual(sealed, sealSessionCookie("header.payload.signature"));
  assert.equal(openSessionCookie(sealed), "header.payload.signature");
});

test("a changed session cookie fails to open", () => {
  const [iv, tag, ct] = sealSessionCookie("token").split(".");
  assert.throws(() => openSessionCookie([iv, tag, ct.slice(0, -1) + (ct.endsWith("A") ? "B" : "A")].join(".")));
});

test("lab payloads encrypt with one side's key and decrypt with the other's", () => {
  const { clinicKey, labKey } = deriveSharedKey();
  assert.equal(decryptWithKey(clinicKey, encryptWithKey(labKey, "HbA1c 7.4%")), "HbA1c 7.4%");
});

test("TLS options require TLS 1.2+ and set key-exchange groups", () => {
  const o = tlsServerOptions();
  assert.equal(o.minVersion, "TLSv1.2");
  assert.equal(typeof o.ecdhCurve, "string");
});
