import { test } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { createApp } from "../app.js";

const app = createApp();

async function staffToken() {
  const res = await request(app).post("/staff/login").send({ user: "drlee", password: "clinic-demo-pass" });
  assert.equal(res.status, 200);
  return res.body.token;
}

test("health check", async () => {
  const res = await request(app).get("/health");
  assert.equal(res.status, 200);
  assert.equal(res.body.ok, true);
});

test("wrong staff password is rejected", async () => {
  const res = await request(app).post("/staff/login").send({ user: "drlee", password: "nope" });
  assert.equal(res.status, 401);
});

test("add a patient, then read back the same IC and notes", async () => {
  const token = await staffToken();
  const created = await request(app)
    .post("/patients")
    .set("Authorization", `Bearer ${token}`)
    .send({ name: "Test Patient", ic: "000000-00-0042", notes: "Follow-up in 2 weeks" });
  assert.equal(created.status, 201);

  const read = await request(app).get(`/patients/${created.body.id}`).set("Authorization", `Bearer ${token}`);
  assert.equal(read.status, 200);
  assert.equal(read.body.ic, "000000-00-0042");
  assert.equal(read.body.notes, "Follow-up in 2 weeks");
});

test("seeded patients decrypt correctly", async () => {
  const token = await staffToken();
  const list = await request(app).get("/patients").set("Authorization", `Bearer ${token}`);
  assert.ok(list.body.length >= 3);
  const one = await request(app).get(`/patients/${list.body[0].id}`).set("Authorization", `Bearer ${token}`);
  assert.match(one.body.ic, /^000000-00-\d{4}$/);
});

test("reading a patient without a token is refused", async () => {
  const res = await request(app).get("/patients/anything");
  assert.equal(res.status, 401);
});

test("book and list an appointment", async () => {
  const token = await staffToken();
  const list = await request(app).get("/patients").set("Authorization", `Bearer ${token}`);
  const booked = await request(app)
    .post("/appointments")
    .send({ patientId: list.body[0].id, time: "2026-12-07T09:00" });
  assert.equal(booked.status, 201);
  const all = await request(app).get("/appointments");
  assert.ok(all.body.some((a) => a.id === booked.body.id));
});

test("lab handshake returns a fingerprint, not the key", async () => {
  const token = await staffToken();
  const res = await request(app).post("/lab/handshake").set("Authorization", `Bearer ${token}`);
  assert.equal(res.status, 200);
  assert.match(res.body.fingerprint, /^[0-9a-f]{16}$/);
});
