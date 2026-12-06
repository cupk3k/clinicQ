import "dotenv/config"; // loads .env first (needed once CLINICQ_NOTES_KEY moves out of the code)
import { createApp } from "./app.js";

const port = Number(process.env.PORT) || 4001;
createApp().listen(port, () => console.log(`ClinicQ listening on http://localhost:${port}`));
