import "dotenv/config"; // loads .env first (needed once CLINICQ_NOTES_KEY moves out of the code)
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import { createApp } from "./app.js";
import { tlsServerOptions } from "./crypto_utils.js";

const port = Number(process.env.PORT) || 4001;
const certDir = process.env.CLINICQ_CERT_DIR || new URL("./certs/", import.meta.url).pathname;
const app = await createApp();

if (process.env.CLINICQ_HTTP === "1") {
  // Plain HTTP for local debugging only: no encrypted transport, cookies without Secure.
  http.createServer(app).listen(port, () => console.log(`ClinicQ (HTTP, debug only) on http://localhost:${port}`));
} else {
  let key, cert;
  try {
    key = fs.readFileSync(`${certDir}/server.key`);
    cert = fs.readFileSync(`${certDir}/server.crt`);
  } catch {
    console.error(`No TLS certificate in ${certDir}. Run: npm run setup`);
    process.exit(1);
  }
  https
    .createServer({ key, cert, ...tlsServerOptions() }, app)
    .listen(port, () => console.log(`ClinicQ on https://localhost:${port}`));
}
