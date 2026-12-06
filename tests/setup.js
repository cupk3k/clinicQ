// Runs before every test file.
// - Sets the notes key so the FIXED version (which reads CLINICQ_NOTES_KEY from the environment)
//   passes the same tests. Test-only value, not a real secret.
// - Uses the in-memory store unless CLINICQ_DB is set (npm run test:db uses MariaDB).
process.env.CLINICQ_NOTES_KEY ??= "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff";
process.env.CLINICQ_DB ??= "memory";
