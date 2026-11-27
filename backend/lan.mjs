import { startLan } from "./lan-config.mjs";

try { await startLan(process.argv.slice(2)); }
catch (error) { console.error("SwarmCloud LAN: " + error.message); process.exit(1); }
