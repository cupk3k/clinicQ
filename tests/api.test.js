import { after, test } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { createApp } from "../app.js";
import { closeStore } from "../store.js";

const app = await createApp();
after(() => closeStore());

async function staffToken() {
  const res = await request(app).post("/staff/login").send({ user: "drlee", password: "clinic-demo-pass" });
  assert.equal(res.status, 200);
  return res.body.token;
}

async function sessionCookie() {
  const res = await request(app).post("/staff/login").send({ user: "nurse.aina", password: "clinic-demo-pass" });
  assert.equal(res.status, 200);
  const raw = res.headers["set-cookie"][0];
  return raw.split(";")[0]; // "cq_session=..."
}

const auth = (t) => ({ Authorization: `Bearer ${t}` });

test("health check", async () => {
  const res = await request(app).get("/health");
  assert.equal(res.status, 200);
  assert.equal(res.body.ok, true);
});

test("the UI is served at /", async () => {
  const res = await request(app).get("/").set("Accept", "text/html");
  assert.equal(res.status, 200);
  assert.match(res.text, /<title>ClinicQ<\/title>/);
});

test("wrong staff password is rejected", async () => {
  const res = await request(app).post("/staff/login").send({ user: "drlee", password: "nope" });
  assert.equal(res.status, 401);
});

test("login sets an HttpOnly, SameSite=Strict, encrypted session cookie", async () => {
  const res = await request(app).post("/staff/login").send({ user: "drlee", password: "clinic-demo-pass" });
  const raw = res.headers["set-cookie"][0];
  assert.match(raw, /^cq_session=/);
  assert.match(raw, /HttpOnly/);
  assert.match(raw, /SameSite=Strict/);
  const value = raw.split(";")[0].slice("cq_session=".length);
  assert.ok(!value.startsWith("eyJ"), "cookie must not be a readable JWT");
  assert.equal(value.split(".").length, 3, "iv.tag.ciphertext");
});

test("the session cookie alone signs you in", async () => {
  const cookie = await sessionCookie();
  const me = await request(app).get("/staff/me").set("Cookie", cookie);
  assert.equal(me.status, 200);
  assert.equal(me.body.id, "nurse.aina");
  assert.equal(me.body.role, "Nurse");
});

test("a tampered session cookie is refused", async () => {
  const cookie = await sessionCookie();
  // Change the first ciphertext character (the last one can hold unused base64 padding bits).
  const [name, value] = cookie.split("=");
  const [iv, tag, ct] = value.split(".");
  const flipped = `${name}=${[iv, tag, (ct[0] === "A" ? "B" : "A") + ct.slice(1)].join(".")}`;
  const res = await request(app).get("/staff/me").set("Cookie", flipped);
  assert.equal(res.status, 401);
});

test("logout clears the cookie", async () => {
  const res = await request(app).post("/staff/logout");
  assert.match(res.headers["set-cookie"][0], /cq_session=;.*Max-Age=0/);
});

test("add a patient, then read back the same IC and notes", async () => {
  const token = await staffToken();
  const created = await request(app)
    .post("/patients")
    .set(auth(token))
    .send({ name: "Test Patient", ic: "000000-00-0042", notes: "Follow-up in 2 weeks", phone: "012-000 0042" });
  assert.equal(created.status, 201);

  const read = await request(app).get(`/patients/${created.body.id}`).set(auth(token));
  assert.equal(read.status, 200);
  assert.equal(read.body.ic, "000000-00-0042");
  assert.equal(read.body.notes, "Follow-up in 2 weeks");
});

test("a badly formatted IC number is rejected", async () => {
  const token = await staffToken();
  const res = await request(app).post("/patients").set(auth(token)).send({ name: "X", ic: "123" });
  assert.equal(res.status, 400);
});

test("the patient list masks IC numbers", async () => {
  const token = await staffToken();
  const list = await request(app).get("/patients").set(auth(token));
  assert.ok(list.body.length >= 5);
  for (const p of list.body) assert.match(p.icMasked, /^••••••-••-••\d{2}$/);
});

test("seeded patients decrypt correctly", async () => {
  const token = await staffToken();
  const list = await request(app).get("/patients").set(auth(token));
  const one = await request(app).get(`/patients/${list.body[0].id}`).set(auth(token));
  assert.match(one.body.ic, /^000000-00-\d{4}$/);
});

test("patient and appointment data need a login", async () => {
  assert.equal((await request(app).get("/patients/anything")).status, 401);
  assert.equal((await request(app).get("/appointments")).status, 401);
  assert.equal((await request(app).post("/appointments").send({})).status, 401);
});

test("book and list an appointment", async () => {
  const token = await staffToken();
  const list = await request(app).get("/patients").set(auth(token));
  const booked = await request(app)
    .post("/appointments")
    .set(auth(token))
    .send({ patientId: list.body[0].id, time: "2026-12-07T09:00", reason: "Check-up" });
  assert.equal(booked.status, 201);
  const all = await request(app).get("/appointments").set(auth(token));
  const mine = all.body.find((a) => a.id === booked.body.id);
  assert.equal(mine.patientName, list.body[0].name);
});

test("lab handshake returns a fingerprint, not the key", async () => {
  const token = await staffToken();
  const res = await request(app).post("/lab/handshake").set(auth(token));
  assert.equal(res.status, 200);
  assert.match(res.body.fingerprint, /^[0-9a-f]{16}$/);
});

test("lab results arrive over the encrypted lab channel", async () => {
  const token = await staffToken();
  const list = await request(app).get("/patients").set(auth(token));
  const mei = list.body.find((p) => p.name === "Mei Sample");
  const res = await request(app).post(`/lab/results/${mei.id}`).set(auth(token));
  assert.equal(res.status, 200);
  assert.ok(res.body.results.some((r) => r.test === "HbA1c"));
  assert.ok(res.body.encryptedBytes > 0);
  assert.ok(!res.body.encryptedPreview.includes("HbA1c"));
});
