// Wipes the ClinicQ database and loads the fake demo data again. Run before a demo take:
//   npm run db:reset
import "dotenv/config";
import { closeStore, initStore } from "../store.js";

const kind = await initStore({ reset: true });
await closeStore();
console.log(`ClinicQ ${kind} database reset to the demo data.`);
